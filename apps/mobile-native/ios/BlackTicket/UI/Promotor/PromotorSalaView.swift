import SwiftUI

// Promotor · Perfil › «Con Black Ticket»: «Sala» (las conversaciones de un evento con el equipo de Black Ticket) y «Accesos» (las
// cuentas de la organización). Vista mínima: la lógica, las llamadas y los textos viven en `Data/PromotorSala.swift`; aquí solo se
// pinta y se pregunta antes de perder lo escrito. Paridad con Android (`ui/promotor/PromotorSala.kt`).

// MARK: Sala

@MainActor
struct PromotorSalaHoja: View {
    @Environment(\.api) private var api
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar

    let eventos: [PromotorEvento]
    let eventoInicial: String?

    @State private var modelo = PromotorSalaModelo()
    @State private var eventoId: String = ""
    @State private var verResueltas = false
    @State private var vista: Vista = .lista
    @State private var textoNuevo = ""
    @State private var respuesta = ""
    @State private var descartando = false

    enum Vista: Equatable { case lista, nueva, conversacion }

    private var evento: PromotorEvento? { eventos.first { (e: PromotorEvento) -> Bool in e.id == eventoId } }

    /// Lo que se perdería al cerrar: lo que se está escribiendo en la conversación nueva o en la respuesta.
    private var textoEnJuego: String {
        switch vista {
        case .lista: return ""
        case .nueva: return textoNuevo
        case .conversacion: return respuesta
        }
    }

    var body: some View {
        AdminHojaMarco(titulo: "Sala con Black Ticket", subtitulo: evento?.titulo) {
            switch vista {
            case .lista: lista
            case .nueva: nueva
            case .conversacion: conversacion
            }
        }
        .adminAlCerrar {
            if SalaLogica.hayTextoSinEnviar(textoEnJuego) { descartando = true } else { cerrar() }
        }
        .interactiveDismissDisabled(SalaLogica.hayTextoSinEnviar(textoEnJuego) || modelo.enviando)
        .hojaConfirmacion(
            $descartando, titulo: AdminDescartar.titulo, mensaje: AdminDescartar.mensaje,
            textoAccion: AdminDescartar.accion, peligro: true
        ) {
            cerrar()
        }
        .hojaMensaje(Binding<MensajeHoja?>(get: { modelo.mensaje }, set: { (nuevo: MensajeHoja?) in modelo.mensaje = nuevo }))
        .onAppear {
            if eventoId.isEmpty { eventoId = eventoInicial ?? eventos.first?.id ?? "" }
        }
        .task(id: eventoId) { await vigilar() }
    }

    /// Lee la sala y la mantiene al día mientras la hoja está abierta: la lista cada 20 s y la conversación abierta cada 12 s.
    private func vigilar() async {
        guard !eventoId.isEmpty else { return }
        await modelo.cargar(api: api, eventoId: eventoId)
        while !Task.isCancelled {
            let segundos: UInt64 = vista == .conversacion ? 12 : 20
            try? await Task.sleep(nanoseconds: segundos * 1_000_000_000)
            if Task.isCancelled { break }
            switch vista {
            case .conversacion: await modelo.refrescarHilo(api: api)
            case .lista: await modelo.cargar(api: api, eventoId: eventoId, silencioso: true)
            case .nueva: break
            }
        }
    }

    // MARK: Lista

    @ViewBuilder private var lista: some View {
        if eventos.count > 1 { selectorDeEvento }
        CargaView(
            estado: modelo.sala, textoCargando: "Abriendo la sala…",
            reintentar: { Task { await modelo.cargar(api: api, eventoId: eventoId) } }
        ) { (sala: SalaDelEvento) in
            contenidoDeLista(sala)
        }
    }

    private var selectorDeEvento: some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            AdminV2TituloGrupo(texto: "Evento")
            AdminFlujoChips(espacio: Esp.s) {
                ForEach(eventos) { (e: PromotorEvento) in
                    ChipBT(titulo: e.titulo, elegido: e.id == eventoId) {
                        guard e.id != eventoId else { return }
                        eventoId = e.id
                        verResueltas = false
                    }
                }
            }
        }
    }

    @ViewBuilder private func contenidoDeLista(_ sala: SalaDelEvento) -> some View {
        Text(SalaLogica.resumenDeSala(sala.resumen))
            .btRol(BtLetra.callout)
            .foregroundStyle(piel.bt.text2)
            .frame(maxWidth: .infinity, alignment: .leading)
        if sala.puedeAbrirHilos {
            BotonBT(titulo: "Nueva conversación", icono: "ph_plus") {
                textoNuevo = ""
                vista = .nueva
            }
        }
        HStack(spacing: Esp.s) {
            ChipBT(titulo: "Abiertas", elegido: !verResueltas) { verResueltas = false }
            ChipBT(titulo: "Resueltas", elegido: verResueltas) { verResueltas = true }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        let visibles: [SalaHilo] = SalaLogica.hilosVisibles(sala.hilos, resueltos: verResueltas)
        if visibles.isEmpty {
            EstadoVacioView(
                icono: "ph_chat_circle",
                titulo: verResueltas ? SalaLogica.sinResueltos : SalaLogica.sinHilos,
                detalle: verResueltas ? SalaLogica.sinResueltosTexto : SalaLogica.sinHilosTexto,
                color: piel.bt.text2)
        } else {
            GrupoBT(filas: visibles.map { (h: SalaHilo) -> DatosFila in fila(h) })
        }
        Text(SalaLogica.noPortado)
            .btRol(BtLetra.caption)
            .foregroundStyle(piel.bt.text3)
            .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func fila(_ h: SalaHilo) -> DatosFila {
        var d = DatosFila(titulo: h.titulo.isEmpty ? "Conversación" : h.titulo)
        d.icono = "ph_chat_circle"
        d.subtitulo = SalaLogica.subtituloDeHilo(h, fecha: Formato.fechaHora(h.ultimoMensaje))
        d.subtituloCompleto = true
        d.valor = h.teToca ? "Te toca" : nil
        d.valorDestacado = h.teToca
        d.accion = { abrir(h) }
        return d
    }

    private func abrir(_ h: SalaHilo) {
        modelo.cerrarHilo()
        respuesta = ""
        vista = .conversacion
        Task { await modelo.abrir(api: api, hiloId: h.id) }
    }

    private func volverALaLista() {
        modelo.cerrarHilo()
        textoNuevo = ""
        respuesta = ""
        vista = .lista
        Task { await modelo.cargar(api: api, eventoId: eventoId, silencioso: true) }
    }

    // MARK: Conversación nueva

    @ViewBuilder private var nueva: some View {
        BotonBT(titulo: "Conversaciones", estilo: .texto, icono: "ph_caret_left") {
            if SalaLogica.hayTextoSinEnviar(textoNuevo) { descartando = true } else { volverALaLista() }
        }
        AdminEvTextoLargo(
            titulo: "¿Qué necesitas?", texto: $textoNuevo, ayuda: "El equipo de Black Ticket te contesta aquí.",
            lineasMinimas: 5, lineasMaximas: 10, maximoDeLetras: SalaLogica.textoMaximo)
        BotonBT(titulo: "Enviar", cargando: modelo.enviando) {
            Task {
                if await modelo.abrirNueva(api: api, eventoId: eventoId, texto: textoNuevo) {
                    textoNuevo = ""
                    respuesta = ""
                    vista = .conversacion
                }
            }
        }
        .disabled(!SalaLogica.puedeEnviar(textoNuevo))
    }

    // MARK: Conversación

    @ViewBuilder private var conversacion: some View {
        BotonBT(titulo: "Conversaciones", estilo: .texto, icono: "ph_caret_left") {
            if SalaLogica.hayTextoSinEnviar(respuesta) { descartando = true } else { volverALaLista() }
        }
        if let abierto = modelo.hilo {
            Text(abierto.hilo.titulo.isEmpty ? "Conversación" : abierto.hilo.titulo)
                .btRol(BtLetra.headline)
                .foregroundStyle(piel.bt.text1)
                .frame(maxWidth: .infinity, alignment: .leading)
            Text(SalaLogica.subtituloDeHilo(abierto.hilo, fecha: nil))
                .btRol(BtLetra.callout)
                .foregroundStyle(piel.bt.text2)
                .frame(maxWidth: .infinity, alignment: .leading)
            VStack(alignment: .leading, spacing: Esp.s) {
                ForEach(SalaLogica.mensajesVisibles(abierto.mensajes)) { (m: SalaMensaje) in
                    burbuja(m)
                }
            }
            if abierto.puedeResponder && !abierto.hilo.resuelto {
                AdminEvTextoLargo(
                    titulo: "Tu respuesta", texto: $respuesta, lineasMinimas: 3, lineasMaximas: 8,
                    maximoDeLetras: SalaLogica.textoMaximo)
                BotonBT(titulo: "Enviar", cargando: modelo.enviando) {
                    Task {
                        if await modelo.responder(api: api, texto: respuesta) { respuesta = "" }
                    }
                }
                .disabled(!SalaLogica.puedeEnviar(respuesta))
            } else {
                AdminV2Aviso(texto: SalaLogica.sinRespuestas, tipo: .info)
            }
            if abierto.puedeCambiarEstado {
                BotonBT(titulo: abierto.hilo.resuelto ? "Reabrir" : "Marcar resuelto", estilo: .secundario) {
                    Task { await modelo.marcar(api: api, resuelto: !abierto.hilo.resuelto) }
                }
                .disabled(modelo.enviando)
            }
        } else if modelo.abriendoHilo {
            EstadoCargandoView(texto: "Abriendo la conversación…")
        } else {
            EstadoVacioView(
                icono: "ph_warning_circle", titulo: "No se pudo abrir la conversación",
                detalle: "Vuelve a la lista e inténtalo otra vez.", color: piel.bt.text2)
        }
    }

    @ViewBuilder private func burbuja(_ m: SalaMensaje) -> some View {
        let persona: Bool = SalaLogica.esMensajeDePersona(m)
        VStack(alignment: .leading, spacing: 4) {
            if persona {
                Text(SalaLogica.autorDe(m) + " · " + Formato.fechaHora(m.creado))
                    .btRol(BtLetra.caption)
                    .foregroundStyle(piel.bt.text2)
            }
            Text(m.texto)
                .btRol(persona ? BtLetra.body : BtLetra.callout)
                .foregroundStyle(persona ? piel.bt.text1 : piel.bt.text2)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(Esp.m)
        .background(m.mio ? piel.bt.surface3 : piel.bt.surface2, in: RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous))
        .accessibilityElement(children: .combine)
    }
}

// MARK: Accesos

@MainActor
struct PromotorAccesosHoja: View {
    @Environment(\.api) private var api
    @Environment(\.piel) private var piel

    @State private var modelo = PromotorAccesosModelo()
    @State private var busqueda = ""
    @State private var elegida: SalaCuenta?
    @State private var eligiendo = false
    @State private var confirmaContrasena = false
    @State private var confirmaActiva = false

    var body: some View {
        AdminHojaMarco(titulo: "Accesos", subtitulo: subtitulo) {
            CargaView(
                estado: modelo.cuentas, textoCargando: "Buscando los accesos…",
                reintentar: { Task { await modelo.cargar(api: api) } }
            ) { (cuentas: [SalaCuenta]) in
                contenido(cuentas)
            }
        }
        .task { await modelo.cargar(api: api) }
        .hojaEleccion(
            $eligiendo, titulo: elegida?.nombre ?? "Acceso",
            opciones: [
                OpcionHoja(
                    clave: "contrasena", titulo: elegida.map { (c: SalaCuenta) -> String in SalaLogica.textoDeContrasena(c) } ?? "Contraseña",
                    detalle: elegida.map { (c: SalaCuenta) -> String in SalaLogica.detalleDeContrasena(c) }),
                OpcionHoja(
                    clave: "activa", titulo: (elegida?.activa ?? true) ? "Deshabilitar" : "Habilitar",
                    detalle: (elegida?.activa ?? true) ? "Deja de poder entrar hasta que lo habilites." : "Vuelve a poder entrar."),
            ]
        ) { (o: OpcionHoja) in
            // La hoja de elección se está cerrando: la confirmación espera a que termine para no perderse.
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.45) {
                if o.clave == "contrasena" { confirmaContrasena = true } else { confirmaActiva = true }
            }
        }
        .hojaConfirmacion(
            $confirmaContrasena,
            titulo: elegida.map { (c: SalaCuenta) -> String in SalaLogica.preguntaDeContrasena(c) } ?? "¿Cambiar la contraseña?",
            mensaje: elegida.map { (c: SalaCuenta) -> String in SalaLogica.detalleDeContrasena(c) } ?? "",
            textoAccion: elegida.map { (c: SalaCuenta) -> String in SalaLogica.textoDeContrasena(c) } ?? "Cambiar",
            peligro: true
        ) {
            guard let cuenta = elegida else { return }
            Task { await modelo.contrasenaNueva(api: api, cuenta: cuenta) }
        }
        .hojaConfirmacion(
            $confirmaActiva,
            titulo: (elegida?.activa ?? true) ? "¿Deshabilitar \(elegida?.nombre ?? "este acceso")?" : "¿Habilitar \(elegida?.nombre ?? "este acceso")?",
            mensaje: (elegida?.activa ?? true)
                ? "Quien lo usa ya no podrá entrar. Puedes habilitarlo cuando quieras."
                : "Vuelve a poder entrar con su contraseña de siempre.",
            textoAccion: (elegida?.activa ?? true) ? "Deshabilitar" : "Habilitar",
            peligro: elegida?.activa ?? true
        ) {
            guard let cuenta = elegida else { return }
            Task { await modelo.cambiarActiva(api: api, cuenta: cuenta, activa: !cuenta.activa) }
        }
        .hojaMensaje(Binding<MensajeHoja?>(get: { modelo.mensaje }, set: { (nuevo: MensajeHoja?) in modelo.mensaje = nuevo }))
    }

    private var subtitulo: String? {
        modelo.cuentas.valor.map { (c: [SalaCuenta]) -> String in SalaLogica.resumenDeCuentas(c) }
    }

    @ViewBuilder private func contenido(_ cuentas: [SalaCuenta]) -> some View {
        if cuentas.isEmpty {
            EstadoVacioView(
                icono: "ph_key", titulo: SalaLogica.sinCuentas, detalle: SalaLogica.sinCuentasTexto, color: piel.bt.text2)
        } else {
            CampoBT(titulo: "Buscar", texto: $busqueda, marcador: "Nombre, usuario o sucursal", mayusculas: .never, corregir: false)
            let grupos = SalaLogica.cuentasPorSucursal(cuentas, consulta: busqueda)
            if grupos.isEmpty {
                EstadoVacioView(
                    icono: "ph_magnifying_glass", titulo: "Sin resultados", detalle: "Prueba con otro nombre o sucursal.",
                    color: piel.bt.text2)
            } else {
                ForEach(grupos, id: \.sucursal) { (g: (sucursal: String, cuentas: [SalaCuenta])) in
                    GrupoBT(titulo: g.sucursal, filas: g.cuentas.map { (c: SalaCuenta) -> DatosFila in fila(c) })
                }
            }
        }
        Text(SalaLogica.noPortado)
            .btRol(BtLetra.caption)
            .foregroundStyle(piel.bt.text3)
            .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func fila(_ c: SalaCuenta) -> DatosFila {
        var d = DatosFila(titulo: c.nombre.isEmpty ? c.usuario : c.nombre)
        d.icono = c.clase == "PUNTO" ? "ph_key" : "ph_user"
        d.subtitulo = SalaLogica.etiquetaDeCuenta(c) + (c.usuario.isEmpty ? "" : " · \(c.usuario)")
        d.subtituloCompleto = true
        d.valor = c.activa ? nil : "Deshabilitada"
        d.accion = {
            elegida = c
            eligiendo = true
        }
        return d
    }
}
