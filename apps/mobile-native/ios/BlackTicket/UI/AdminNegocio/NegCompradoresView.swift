import SwiftUI

// M-ADMIN-2 (iOS) · Compradores (sección de Órdenes): quién compró, cuánto y cuándo, armado con las órdenes recientes; el buscador
// le pregunta al API por nombre, correo o folio. Tocar a alguien abre sus órdenes y desde ahí se le escribe o se le reenvían los
// boletos. Gemela de `CompradoresPantalla.kt` de Android.

enum NegTonos {
    /// El tono de una etiqueta según el estado de la orden (misma regla que usa Órdenes).
    static func deOrden(_ estado: String) -> NegEtiqueta.Tono {
        switch AdminEtiquetas.tonoOrden(estado) {
        case .exito: return .bueno
        case .aviso: return .aviso
        case .peligro: return .malo
        case .neutro: return .neutro
        }
    }
}

struct NegCompradoresView: View {
    @Environment(\.api) private var api
    @Environment(\.piel) private var piel
    @Environment(SessionStore.self) private var sesion

    var organizacionId: String? = nil

    @State private var texto = ""
    @State private var buscado = ""
    @State private var orden: NegOrdenDeCompradores = .recientes
    @State private var estado: EstadoCarga<AdminOrdenesPagina> = .inicial
    @State private var aviso: String? = nil
    @State private var abierto: NegComprador? = nil
    @State private var archivo: NegArchivo? = nil
    @State private var mensaje: MensajeHoja? = nil

    private var rol: String? { sesion.usuario?.role }

    var body: some View {
        VStack(spacing: 0) {
            TopBarBT(titulo: "Compradores", subtitulo: subtitulo)
            VStack(spacing: Esp.s) {
                buscador.padding(.horizontal, Esp.margen)
                NegChips(opciones: NegOrdenDeCompradores.allCases, elegido: orden, titulo: { (o: NegOrdenDeCompradores) -> String in o.titulo }) {
                    (o: NegOrdenDeCompradores) in orden = o
                }
            }
            .padding(.bottom, Esp.s)
            ScrollView {
                VStack(spacing: Esp.s) { cuerpo }
                    .padding(.horizontal, Esp.margen)
                    .padding(.bottom, Esp.xl)
                    .frame(maxWidth: 720)
                    .frame(maxWidth: .infinity)
            }
            .refreshable { await cargar(limpiar: false) }
        }
        .background(piel.fondo.ignoresSafeArea())
        // El buscador espera medio segundo sin teclear antes de preguntarle al API.
        .task(id: texto) {
            let limpio: String = texto.trimmingCharacters(in: .whitespacesAndNewlines)
            if limpio == buscado { return }
            try? await Task.sleep(nanoseconds: 500_000_000)
            if Task.isCancelled { return }
            buscado = limpio
        }
        .task(id: buscado + "|" + (organizacionId ?? "")) { await cargar(limpiar: true) }
        .sheet(item: $archivo) { (a: NegArchivo) in HojaCompartir(elementos: [a.url]) }
        .sheet(item: $abierto) { (c: NegComprador) in NegCompradorHoja(comprador: c, rol: rol) }
        .hojaMensaje($mensaje)
    }

    private var subtitulo: String? {
        guard let pagina = estado.valor else { return nil }
        let n: Int = NegCompradoresLogica.agrupar(pagina.filas, orden: orden).compradores.count
        if n == 0 { return nil }
        return n == 1 ? "1 comprador" : "\(n) compradores"
    }

    private var buscador: some View {
        HStack(spacing: Esp.s) {
            IconoBT("ph_magnifying_glass", tam: 20).foregroundStyle(piel.bt.text2)
            TextField("Nombre, correo o folio", text: $texto)
                .font(BtLetra.body.font)
                .foregroundStyle(piel.bt.text1)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .submitLabel(.search)
                .onSubmit { buscado = texto.trimmingCharacters(in: .whitespacesAndNewlines) }
            if !texto.isEmpty {
                Button { texto = "" } label: {
                    IconoBT("ph_x_circle", tam: 20)
                        .foregroundStyle(piel.bt.text2)
                        .frame(width: Alto.toque, height: Alto.toque)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Borrar la búsqueda")
            }
        }
        .padding(.leading, Esp.m)
        .frame(minHeight: BtTamano.buscador)
        .background(piel.bt.surface3, in: Capsule())
        .overlay(Capsule().stroke(piel.bt.controlLine, lineWidth: 1))
    }

    // MARK: Carga

    private func cargar(limpiar: Bool) async {
        if limpiar || estado.valor == nil { estado = .cargando }
        do {
            let pagina = try await NegServicio(api: api).ordenes(texto: buscado, organizacionId: organizacionId)
            aviso = nil
            estado = .listo(pagina)
        } catch {
            if esCancelacion(error) { return }
            if !limpiar, estado.valor != nil {
                aviso = "No pudimos actualizar la lista. Mostramos lo que ya tenías."
                return
            }
            estado = EstadoCarga<AdminOrdenesPagina>.desde(error)
        }
    }

    // MARK: Cuerpo

    @ViewBuilder private var cuerpo: some View {
        switch estado {
        case .inicial, .cargando:
            ForEach(0..<5, id: \.self) { (_: Int) in
                RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous)
                    .fill(piel.bt.surface2)
                    .frame(height: 84)
                    .accessibilityHidden(true)
            }
        case .fallo(let mensaje, let sinSenal):
            EstadoErrorView(mensaje: mensaje, sinSenal: sinSenal) { Task { await cargar(limpiar: true) } }
        case .listo(let pagina):
            let directorio: NegDirectorio = NegCompradoresLogica.agrupar(pagina.filas, orden: orden)
            if let aviso { BannerAviso(texto: aviso, tipo: .aviso) }
            if directorio.compradores.isEmpty {
                EstadoVacioView(
                    icono: "ph_magnifying_glass",
                    titulo: buscado.isEmpty ? "Todavía no hay compradores" : "No encontramos a nadie",
                    detalle: buscado.isEmpty
                        ? "Cuando alguien compre boletos aparecerá aquí." : "Prueba con otro nombre, un correo o el folio de la orden.",
                    color: piel.bt.text2)
            } else {
                Text(notaDelDirectorio(pagina, directorio))
                    .btRol(BtLetra.caption)
                    .foregroundStyle(piel.bt.text2)
                    .frame(maxWidth: .infinity, alignment: .leading)
                ForEach(directorio.compradores) { (c: NegComprador) in
                    Button { abierto = c } label: { fila(c) }
                        .buttonStyle(EstiloPresionado())
                        .accessibilityHint("Abre sus órdenes")
                }
                BotonBT(titulo: "Exportar compradores (CSV)", estilo: .secundario, icono: "ph_export") {
                    exportar(directorio.compradores)
                }
                .padding(.top, Esp.s)
            }
        }
    }

    private func notaDelDirectorio(_ pagina: AdminOrdenesPagina, _ d: NegDirectorio) -> String {
        let n: Int = pagina.filas.count
        var base: String
        if pagina.hayMas {
            base = "Según las \(n) órdenes más recientes" + (buscado.isEmpty ? "; busca por nombre o correo para encontrar a alguien más." : ".")
        } else {
            base = "\(d.compradores.count) \(d.compradores.count == 1 ? "comprador" : "compradores") en \(n) \(n == 1 ? "orden" : "órdenes")."
        }
        if d.sinIdentificar > 0 {
            base += " \(d.sinIdentificar) \(d.sinIdentificar == 1 ? "orden" : "órdenes") de taquilla sin comprador no se cuentan."
        }
        return base
    }

    private func fila(_ c: NegComprador) -> some View {
        NegTarjeta {
            HStack(spacing: Esp.m) {
                AvatarBT(iniciales: inicialesDe(nombre: c.nombre, correo: c.correo), color: piel.acento, tamano: 44)
                VStack(alignment: .leading, spacing: 2) {
                    Text(c.titulo).btRol(BtLetra.bodyStrong).foregroundStyle(piel.bt.text1).lineLimit(1)
                    if let correo = c.correo, correo != c.titulo {
                        Text(correo).btRol(BtLetra.caption).foregroundStyle(piel.bt.text2).lineLimit(1)
                    }
                    Text(detalleDeFila(c)).btRol(BtLetra.caption).foregroundStyle(piel.bt.text2).lineLimit(2)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                Text(Formato.pesos(c.gastado)).btRol(BtLetra.figure).foregroundStyle(piel.bt.text1)
            }
        }
        .accessibilityElement(children: .combine)
    }

    private func detalleDeFila(_ c: NegComprador) -> String {
        var partes: [String] = []
        partes.append("\(c.ordenes.count) \(c.ordenes.count == 1 ? "orden" : "órdenes")")
        if c.boletos > 0 { partes.append(Formato.boletos(c.boletos)) }
        let ultima: String = Formato.fechaHora(c.ultimaCompra)
        if !ultima.isEmpty { partes.append(ultima) }
        return partes.joined(separator: " · ")
    }

    private func exportar(_ lista: [NegComprador]) {
        let nombre: String = "compradores-\(Formato.fechaIsoDelDiaMx(Date())).csv"
        if let a = NegArchivos.escribirCsv(nombre: nombre, texto: NegCompradoresLogica.csv(lista)) {
            archivo = a
        } else {
            mensaje = MensajeHoja.error("No pudimos preparar el archivo. Revisa que haya espacio en el teléfono.")
        }
    }
}

// MARK: Un comprador

/// Un comprador: lo que lleva gastado, sus órdenes y la manera de escribirle o reenviarle sus boletos.
struct NegCompradorHoja: View {
    @Environment(\.api) private var api
    @Environment(\.piel) private var piel
    @Environment(\.openURL) private var abrirURL

    let comprador: NegComprador
    let rol: String?

    @State private var confirmando = false
    @State private var enviando = false
    @State private var mensaje: MensajeHoja? = nil

    private var c: NegComprador { comprador }

    /// La última orden pagada con un correo de verdad: a esa se le reenvían los boletos.
    private var ultima: AdminOrdenFila? {
        for o in c.ordenesRecientes where o.estado.uppercased() == "COMPLETED" && !o.correoEsRelleno { return o }
        return nil
    }

    var body: some View {
        NegHojaMarco(titulo: c.titulo, subtitulo: c.correo, puedeCerrar: !enviando) {
            NegDosColumnas {
                NegCifra(titulo: "Ha gastado", valor: Formato.pesos(c.gastado))
            } derecha: {
                NegCifra(
                    titulo: "Boletos", valor: Formato.entero(c.boletos),
                    nota: "\(c.ordenes.count) \(c.ordenes.count == 1 ? "orden" : "órdenes")")
            }
            acciones
            NegTitulo(texto: "Órdenes")
            ForEach(c.ordenesRecientes) { (o: AdminOrdenFila) in
                filaDeOrden(o)
            }
        } pie: {
            EmptyView()
        }
        .hojaMensaje($mensaje)
        .hojaConfirmacion(
            $confirmando,
            titulo: "¿Reenviar los boletos?",
            mensaje: mensajeDeReenvio,
            textoAccion: "Reenviar",
            alConfirmar: { Task { await reenviar() } })
    }

    private var mensajeDeReenvio: String {
        guard let u = ultima else { return "" }
        let correo: String = u.correo ?? "su correo"
        var texto: String = "Mandamos otra vez a \(correo) el correo con los boletos de la orden \(u.folio)"
        if let evento = u.evento, !evento.isEmpty { texto += " (\(evento))" }
        return texto + "."
    }

    @ViewBuilder private var acciones: some View {
        if c.sePuedeEscribir, let correo = c.correo {
            BotonBT(titulo: "Escribirle", estilo: .secundario, icono: "ph_envelope_simple") {
                let saludo: String = "Hola \(c.nombre ?? "")".trimmingCharacters(in: .whitespaces) + ",\n\n"
                if let url = Soporte.urlCorreo(para: correo, asunto: "Tus boletos de Black Ticket", cuerpo: saludo) {
                    abrirURL(url)
                }
            }
        }
        if NegPermisos.puedeReenviarBoletos(rol), ultima != nil {
            BotonBT(titulo: "Reenviar boletos de la última orden", estilo: .secundario, icono: "ph_paper_plane_tilt", cargando: enviando) {
                confirmando = true
            }
            .disabled(enviando)
        }
    }

    private func filaDeOrden(_ o: AdminOrdenFila) -> some View {
        NegTarjeta {
            HStack(alignment: .top, spacing: Esp.s) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(o.folio).btRol(BtLetra.bodyStrong).foregroundStyle(piel.bt.text1)
                    if let evento = o.evento, !evento.isEmpty {
                        Text(evento).btRol(BtLetra.caption).foregroundStyle(piel.bt.text2)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                Text(AdminFormato.importe(o.esperado, moneda: o.moneda)).btRol(BtLetra.bodyStrong).foregroundStyle(piel.bt.text1)
            }
            HStack(spacing: Esp.s) {
                NegEtiqueta(
                    texto: AdminEtiquetas.etiquetaOrden(o.estado, devolucion: o.devolucion),
                    tono: o.devolucion != nil ? .neutro : NegTonos.deOrden(o.estado))
                Text(detalleDeOrden(o)).btRol(BtLetra.caption).foregroundStyle(piel.bt.text2).lineLimit(2)
            }
            if let devolucion = o.devolucion {
                Text(AdminEtiquetas.fraseDevolucion(devolucion))
                    .btRol(BtLetra.caption)
                    .foregroundStyle(piel.bt.text2)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .accessibilityElement(children: .combine)
    }

    private func detalleDeOrden(_ o: AdminOrdenFila) -> String {
        var partes: [String] = []
        let cuando: String = Formato.fechaHora(o.creada)
        if !cuando.isEmpty { partes.append(cuando) }
        partes.append(AdminEtiquetas.canal(o.canal))
        if o.boletos > 0 { partes.append(Formato.boletos(o.boletos)) }
        return partes.joined(separator: " · ")
    }

    private func reenviar() async {
        guard let u = ultima else { return }
        enviando = true
        defer { enviando = false }
        do {
            try await NegServicio(api: api).reenviarBoletos(ordenId: u.id)
            mensaje = MensajeHoja.exito("Boletos reenviados", detalle: "Mandamos otra vez los boletos a \(u.correo ?? "su correo").")
        } catch {
            if esCancelacion(error) { return }
            mensaje = MensajeHoja.error(NegErrores.mensaje(error), titulo: "No se pudo reenviar")
        }
    }
}
