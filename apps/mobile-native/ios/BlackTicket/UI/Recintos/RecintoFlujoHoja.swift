import SwiftUI

// El camino de un mapa: Borrador → Revisión → Publicado → Archivo. Aquí se ve en cuál va, qué sigue y las versiones anteriores
// (para volver a una). Publicar, archivar y restaurar cambian lo que ven los compradores: siempre piden confirmación.
// La regla de qué se puede hacer vive en el API; la app solo pinta las acciones que le tocan al estado (`AccionFlujo`).

struct RecintoFlujoHoja: View {
    @Environment(\.piel) private var piel

    @Bindable var modelo: RecintoEditorModelo

    @State private var pendiente: AccionFlujo?
    @State private var confirmaAccion = false
    @State private var versionPorRestaurar: VersionMapa?
    @State private var confirmaRestaurar = false
    @State private var haciendo = false

    private static let pasos: [EstadoMapaRecinto] = [.borrador, .revision, .publicado, .archivo]

    private var acciones: [AccionFlujo] {
        guard modelo.puedeUsarIA else { return [] }
        return AccionFlujo.disponibles(estado: modelo.estado, ventasBloqueadas: modelo.flujo?.ventasBloqueadas ?? false)
    }

    var body: some View {
        RecintoHojaMarco(titulo: "Estado del mapa", subtitulo: modelo.estado.titulo) {
            progreso
            Text(modelo.estado.ayuda)
                .btRol(BtLetra.callout)
                .foregroundStyle(piel.bt.text2)
            if modelo.sucio {
                BannerAviso(texto: "Tienes cambios sin guardar. Guárdalos antes de cambiar el estado.", tipo: .aviso, tamano: 13)
            }
            if !modelo.puedeUsarIA {
                BannerAviso(texto: "Tu cuenta puede ver el estado, pero no cambiarlo.", tipo: .info, tamano: 13)
            }
            if let f = modelo.flujo {
                datos(f)
                if f.ventasBloqueadas {
                    BannerAviso(
                        texto: "Ya hay \(MotorMapa.numero(f.boletosVendidos)) boletos vendidos con este mapa. Por eso no se puede archivar ni volver a una versión anterior.",
                        tipo: .aviso, tamano: 13)
                }
                if !f.versiones.isEmpty { versiones(f) }
            }
        } pie: {
            ForEach(Array(acciones.enumerated()), id: \.offset) { item in
                BotonBT(
                    titulo: item.element.titulo, estilo: item.offset == 0 ? .primario : .secundario,
                    cargando: haciendo && pendiente == item.element
                ) { pedir(item.element) }
                .disabled(modelo.sucio || haciendo)
            }
        }
        .hojaMensaje($modelo.mensaje)
        .hojaConfirmacion(
            $confirmaAccion, titulo: pendiente.map { (a: AccionFlujo) -> String in titulo(de: a) } ?? "",
            mensaje: pendiente.map { (a: AccionFlujo) -> String in explicacion(de: a) } ?? "",
            textoAccion: pendiente?.titulo ?? "Continuar", peligro: pendiente == .archivar
        ) {
            if let a = pendiente { Task { await ejecutar(a) } }
        }
        .hojaConfirmacion(
            $confirmaRestaurar, titulo: "¿Volver a la versión \(versionPorRestaurar?.version ?? 0)?",
            mensaje: "El mapa de ahora se reemplaza por esa versión y queda como borrador. Lo de ahora se conserva en el historial.",
            textoAccion: "Restaurar", peligro: true
        ) {
            if let v = versionPorRestaurar { Task { await restaurar(v) } }
        }
    }

    // MARK: Progreso

    private var progreso: some View {
        let actual = Self.pasos.firstIndex(of: modelo.estado) ?? -1
        return HStack(alignment: .top, spacing: 0) {
            ForEach(Array(Self.pasos.enumerated()), id: \.offset) { item in
                let hecho = item.offset < actual
                let esActual = item.offset == actual
                VStack(spacing: Esp.s) {
                    ZStack {
                        Circle()
                            .fill(esActual ? piel.bt.gold : (hecho ? piel.bt.goldWash : piel.bt.surface3))
                            .frame(width: 32, height: 32)
                        if hecho {
                            IconoBT("ph_check", tam: 16).foregroundStyle(piel.bt.goldText)
                        } else {
                            Text("\(item.offset + 1)")
                                .btRol(BtLetra.caption)
                                .foregroundStyle(esActual ? piel.bt.onPrimary : piel.bt.text2)
                        }
                    }
                    Text(item.element.titulo)
                        .btRol(BtLetra.caption)
                        .foregroundStyle(esActual ? piel.bt.text1 : piel.bt.text2)
                        .multilineTextAlignment(.center)
                        .lineLimit(2)
                }
                .frame(maxWidth: .infinity)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("\(item.element.titulo)\(esActual ? ", paso actual" : (hecho ? ", hecho" : ""))")
            }
        }
        .padding(.vertical, Esp.s)
    }

    // MARK: Datos

    private func datos(_ f: FlujoMapa) -> some View {
        VStack(spacing: 0) {
            fila("Versión", "\(f.version)")
            if !f.publicadoEn.isEmpty { fila("Publicado", Formato.fechaHora(f.publicadoEn)) }
            if !f.enviadoARevision.isEmpty && modelo.estado == .revision { fila("Enviado a revisión", Formato.fechaHora(f.enviadoARevision)) }
            fila("Eventos que lo usan", "\(f.eventosLigados)")
            fila("Boletos vendidos", MotorMapa.numero(f.boletosVendidos))
        }
        .background(piel.bt.surface1, in: RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous))
    }

    private func fila(_ etiqueta: String, _ valor: String) -> some View {
        HStack {
            Text(etiqueta).btRol(BtLetra.callout).foregroundStyle(piel.bt.text2)
            Spacer(minLength: Esp.m)
            Text(valor).btRol(BtLetra.bodyStrong).foregroundStyle(piel.bt.text1).multilineTextAlignment(.trailing)
        }
        .padding(.horizontal, Esp.m)
        .frame(minHeight: 44)
        .accessibilityElement(children: .combine)
    }

    // MARK: Versiones

    private func versiones(_ f: FlujoMapa) -> some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            Text("Versiones anteriores").btRol(BtLetra.bodyStrong).foregroundStyle(piel.bt.text1)
            ForEach(f.versiones.prefix(15)) { (v: VersionMapa) in
                HStack(spacing: Esp.m) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Versión \(v.version) · \(v.estado.titulo)")
                            .btRol(BtLetra.bodyStrong)
                            .foregroundStyle(piel.bt.text1)
                        Text(subtituloVersion(v)).btRol(BtLetra.caption).foregroundStyle(piel.bt.text2).lineLimit(2)
                    }
                    Spacer(minLength: 0)
                    if modelo.puedeUsarIA && v.version != f.version {
                        Button("Restaurar") {
                            versionPorRestaurar = v
                            confirmaRestaurar = true
                        }
                        .font(BtLetra.bodyStrong.v4Font)
                        .foregroundStyle(f.ventasBloqueadas || modelo.sucio ? piel.bt.textOff : piel.bt.goldText)
                        .frame(minWidth: BtTamano.tactilMinimo, minHeight: BtTamano.tactilMinimo)
                        .disabled(f.ventasBloqueadas || modelo.sucio || haciendo)
                    }
                }
                .padding(.horizontal, Esp.m)
                .frame(maxWidth: .infinity, minHeight: BtTamano.fila, alignment: .leading)
                .background(piel.bt.surface1, in: RoundedRectangle(cornerRadius: BtRadio.sm, style: .continuous))
            }
        }
    }

    private func subtituloVersion(_ v: VersionMapa) -> String {
        var partes: [String] = []
        if !v.etiqueta.isEmpty { partes.append(v.etiqueta) }
        if !v.fecha.isEmpty { partes.append(Formato.fechaHora(v.fecha)) }
        return partes.joined(separator: " · ")
    }

    // MARK: Acciones

    private func titulo(de a: AccionFlujo) -> String {
        switch a {
        case .publicar: return "¿Publicar este mapa?"
        case .archivar: return "¿Archivar este mapa?"
        case .enviarARevision: return "¿Enviar a revisión?"
        case .volverABorrador: return "¿Volver a borrador?"
        }
    }

    private func explicacion(de a: AccionFlujo) -> String {
        switch a {
        case .publicar:
            return "Los eventos que usan este recinto mostrarán este mapa a los compradores. Si ya hay un mapa publicado, este lo reemplaza."
        case .archivar:
            return "El mapa deja de usarse. Los eventos que lo usan quedan sin mapa publicado hasta que publiques otro."
        case .enviarARevision:
            return "Queda en revisión para que alguien más lo apruebe."
        case .volverABorrador:
            return "Vuelve a ser un borrador que puedes seguir cambiando."
        }
    }

    private func pedir(_ a: AccionFlujo) {
        pendiente = a
        if a.pideConfirmacion { confirmaAccion = true } else { Task { await ejecutar(a) } }
    }

    private func ejecutar(_ a: AccionFlujo) async {
        haciendo = true
        defer { haciendo = false }
        let ok = await modelo.hacer(a)
        if ok { modelo.mensaje = MensajeHoja.exito(exito(de: a)) }
    }

    private func exito(de a: AccionFlujo) -> String {
        switch a {
        case .publicar: return "Mapa publicado"
        case .archivar: return "Mapa archivado"
        case .enviarARevision: return "Enviado a revisión"
        case .volverABorrador: return "Volvió a borrador"
        }
    }

    private func restaurar(_ v: VersionMapa) async {
        haciendo = true
        defer { haciendo = false }
        if await modelo.restaurar(v) {
            modelo.mensaje = MensajeHoja.exito("Versión restaurada", detalle: "El mapa volvió a la versión \(v.version) como borrador.")
        }
    }
}
