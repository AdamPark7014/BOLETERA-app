import Observation
import SwiftUI

// M-EVENTOS (iOS) · «Cancelar evento» con proyección. Gemelo de `HojaCancelarEvento` (`HojasDeRiesgo.kt`), en tres pasos sin atajos:
//   1. Motivo: por qué se cancela y de quién es la causa (organizador = además se paga bonificación del 20 %; causa ajena = se
//      justifica).
//   2. Impacto: «Calcular el impacto» pide la proyección (`dryRun: true`): cuántas órdenes se devuelven, cuánto dinero y cuánta
//      bonificación. Todavía no se mueve un peso.
//   3. Hecho: cuántas órdenes se devolvieron y cuáles fallaron.
// El botón rojo «Cancelar el evento» solo se enciende con la proyección VIGENTE (si cambia el motivo o la causa se descarta y hay
// que calcularla otra vez) Y el nombre del evento escrito; después pide una confirmación fuerte. Solo entonces se manda
// `dryRun: false`. Si el servidor no contesta bien, no se invita a repetir: se pide revisar el evento y sus órdenes primero.

// MARK: Modelo

enum AdminEvRiesgoPasoDeCancelar: Equatable {
    case motivo
    case impacto
    case hecho
}

@MainActor @Observable
final class AdminEvRiesgoCancelarModelo {
    let evento: AdminEvEditable
    let servicio: AdminEventosServicio

    var paso: AdminEvRiesgoPasoDeCancelar = AdminEvRiesgoPasoDeCancelar.motivo
    var proyeccion: AdminEvProyeccion? = nil
    var resultado: AdminEvResultadoDeCancelacion? = nil
    var calculando: Bool = false
    var cancelando: Bool = false
    var fallo: AdminEvRiesgoFallo? = nil
    /// Lo que se escribió y eligió cuando se calculó la proyección (ver `AdminEvRiesgoReglas.firmaDeCancelacion`).
    private var firmaDeLaProyeccion: String? = nil

    init(evento: AdminEvEditable, servicio: AdminEventosServicio) {
        self.evento = evento
        self.servicio = servicio
    }

    /// ¿La proyección que se ve todavía corresponde a lo que está escrito ahora?
    func proyeccionVigente(motivo: String, imputable: Bool?, justificacion: String) -> Bool {
        guard proyeccion != nil, let firma = firmaDeLaProyeccion else { return false }
        return firma == AdminEvRiesgoReglas.firmaDeCancelacion(motivo: motivo, imputable: imputable, justificacion: justificacion)
    }

    /// Pide la proyección (`dryRun: true`: no mueve dinero). Solo con motivo y causa en regla.
    func proyectar(motivo: String, imputable: Bool?, justificacion: String) async {
        if calculando || cancelando || paso == AdminEvRiesgoPasoDeCancelar.hecho { return }
        let falta: String? = AdminEvEdicion.faltaParaProyectarCancelacion(
            motivo: motivo, imputable: imputable, justificacion: justificacion)
        if falta != nil { return }
        guard let esImputable = imputable else { return }
        let firma: String = AdminEvRiesgoReglas.firmaDeCancelacion(motivo: motivo, imputable: imputable, justificacion: justificacion)
        let queSeManda: String = AdminEvRiesgoReglas.justificacionQueSeManda(imputable: esImputable, justificacion: justificacion)
        calculando = true
        fallo = nil
        defer { calculando = false }
        do {
            let calculada: AdminEvProyeccion = try await servicio.proyectarCancelacion(
                eventoId: evento.id, motivo: motivo, imputable: esImputable, justificacion: queSeManda)
            proyeccion = calculada
            firmaDeLaProyeccion = firma
            paso = AdminEvRiesgoPasoDeCancelar.impacto
        } catch {
            if esCancelacion(error) { return }
            fallo = AdminEvRiesgoFallo.de(error)
        }
    }

    /// Cancela de verdad (`dryRun: false`). Solo con la proyección vigente Y el nombre del evento escrito; si no, no manda nada.
    /// Devuelve lo que contestó el servidor, o `nil`.
    func cancelar(motivo: String, imputable: Bool?, justificacion: String, escrito: String) async -> AdminEvResultadoDeCancelacion? {
        if cancelando || calculando || resultado != nil { return nil }
        if paso != AdminEvRiesgoPasoDeCancelar.impacto { return nil }
        guard let esImputable = imputable else { return nil }
        let vigente: Bool = proyeccionVigente(motivo: motivo, imputable: imputable, justificacion: justificacion)
        let autorizado: Bool = AdminEvRiesgoReglas.puedeCancelarDeVerdad(
            proyeccionVigente: vigente, escrito: escrito, titulo: evento.titulo)
        if !autorizado { return nil }
        let queSeManda: String = AdminEvRiesgoReglas.justificacionQueSeManda(imputable: esImputable, justificacion: justificacion)
        cancelando = true
        fallo = nil
        defer { cancelando = false }
        do {
            let hecho: AdminEvResultadoDeCancelacion = try await servicio.cancelar(
                eventoId: evento.id, motivo: motivo, imputable: esImputable, justificacion: queSeManda)
            resultado = hecho
            paso = AdminEvRiesgoPasoDeCancelar.hecho
            return hecho
        } catch {
            // Con dinero de por medio, ni una cancelación a medias del lado de la app es un «no pasó nada».
            fallo = AdminEvRiesgoFallo.de(
                error, dudaSi: "No supimos si se canceló: revisa el evento y sus órdenes antes de volver a intentarlo.")
            return nil
        }
    }

    /// Lo escrito cambió: la proyección ya no vale. Si estaba a la vista, se regresa al motivo para calcularla otra vez.
    func invalidarLaProyeccion() {
        if cancelando || paso == AdminEvRiesgoPasoDeCancelar.hecho { return }
        if proyeccion == nil && firmaDeLaProyeccion == nil { return }
        proyeccion = nil
        firmaDeLaProyeccion = nil
        paso = AdminEvRiesgoPasoDeCancelar.motivo
    }

    /// «Cambiar el motivo»: se descarta la proyección y se vuelve al primer paso.
    func volverAlMotivo() {
        if cancelando || paso == AdminEvRiesgoPasoDeCancelar.hecho { return }
        proyeccion = nil
        firmaDeLaProyeccion = nil
        fallo = nil
        paso = AdminEvRiesgoPasoDeCancelar.motivo
    }
}

// MARK: La hoja

@MainActor
struct AdminEvCancelarHoja: View {
    let evento: AdminEvEditable
    let servicio: AdminEventosServicio
    let alCancelar: () -> Void

    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @State private var modelo: AdminEvRiesgoCancelarModelo
    @State private var motivo: String = ""
    @State private var imputable: Bool? = nil
    @State private var justificacion: String = ""
    @State private var escrito: String = ""
    @State private var intento: Bool = false
    @State private var confirmando: Bool = false

    init(evento: AdminEvEditable, servicio: AdminEventosServicio, alCancelar: @escaping () -> Void) {
        self.evento = evento
        self.servicio = servicio
        self.alCancelar = alCancelar
        self._modelo = State(initialValue: AdminEvRiesgoCancelarModelo(evento: evento, servicio: servicio))
    }

    // MARK: Lo que se sabe

    private var falta: String? {
        AdminEvEdicion.faltaParaProyectarCancelacion(motivo: motivo, imputable: imputable, justificacion: justificacion)
    }

    private var firma: String {
        AdminEvRiesgoReglas.firmaDeCancelacion(motivo: motivo, imputable: imputable, justificacion: justificacion)
    }

    private var nombreEscrito: Bool {
        AdminEvEdicion.confirmaElNombre(escrito: escrito, titulo: evento.titulo)
    }

    /// Un fallo dudoso al cancelar: no se invita a repetir hasta revisar el evento.
    private var bloqueadoPorDuda: Bool {
        modelo.fallo?.incierto == true
    }

    private var puedeCancelar: Bool {
        if modelo.cancelando || bloqueadoPorDuda { return false }
        let vigente: Bool = modelo.proyeccionVigente(motivo: motivo, imputable: imputable, justificacion: justificacion)
        return AdminEvRiesgoReglas.puedeCancelarDeVerdad(proyeccionVigente: vigente, escrito: escrito, titulo: evento.titulo)
    }

    private var tituloDeLaHoja: String {
        modelo.paso == AdminEvRiesgoPasoDeCancelar.hecho ? "Evento cancelado" : "Cancelar evento"
    }

    private var mensajeDeConfirmacion: String {
        guard let p = modelo.proyeccion else { return "Se cancela el evento. No se puede deshacer." }
        return AdminEvRiesgoReglas.mensajeDeConfirmacionDeCancelar(p)
    }

    private var errorDelMotivo: String? {
        if !intento { return nil }
        let largo: Int = motivo.trimmingCharacters(in: .whitespacesAndNewlines).count
        return largo < 10 ? falta : nil
    }

    private var errorDeLaJustificacion: String? {
        if !intento || imputable != false { return nil }
        let largoDelMotivo: Int = motivo.trimmingCharacters(in: .whitespacesAndNewlines).count
        if largoDelMotivo < 10 { return nil }
        let largo: Int = justificacion.trimmingCharacters(in: .whitespacesAndNewlines).count
        return largo < 10 ? falta : nil
    }

    // MARK: Cuerpo

    var body: some View {
        AdminHojaMarco(titulo: tituloDeLaHoja, subtitulo: evento.titulo) {
            contenido
        }
        .scrollDismissesKeyboard(.interactively)
        .safeAreaInset(edge: .bottom, spacing: 0) {
            pie
        }
        .interactiveDismissDisabled(modelo.calculando || modelo.cancelando)
        .onChange(of: firma) { (_: String, _: String) in
            modelo.invalidarLaProyeccion()
            escrito = ""
        }
        .hojaConfirmacion(
            $confirmando,
            titulo: "¿Cancelar «\(evento.titulo)» de verdad?",
            mensaje: mensajeDeConfirmacion,
            textoAccion: "Sí, cancelar y devolver el dinero",
            peligro: true
        ) {
            cancelar()
        }
    }

    @ViewBuilder private var contenido: some View {
        switch modelo.paso {
        case .motivo:
            contenidoDelMotivo
        case .impacto:
            contenidoDelImpacto
        case .hecho:
            contenidoDelResultado
        }
    }

    // MARK: Paso 1 · motivo

    @ViewBuilder private var contenidoDelMotivo: some View {
        let colores: BtColores = piel.bt
        Group {
            AdminV2Aviso(
                texto: "Cancelar un evento cancela los boletos y devuelve el dinero de todas las órdenes pagadas. No se puede deshacer.",
                tipo: .aviso)
            AdminEvTextoLargo(
                titulo: "Motivo de la cancelación", texto: $motivo, error: errorDelMotivo,
                ayuda: "Lo leen los compradores. Mínimo 10 letras.", lineasMinimas: 3, lineasMaximas: 8, maximoDeLetras: 500)
            VStack(alignment: .leading, spacing: Esp.s) {
                Text("¿De quién es la causa?")
                    .font(BtFuente.calloutSemibold)
                    .foregroundStyle(colores.text2)
                AdminFlujoChips(espacio: Esp.s) {
                    ChipBT(titulo: "Del organizador", elegido: imputable == true) {
                        imputable = true
                    }
                    ChipBT(titulo: "Causa ajena", elegido: imputable == false) {
                        imputable = false
                    }
                }
            }
            detalleDeLaCausa
        }
        .disabled(modelo.calculando)
    }

    @ViewBuilder private var detalleDeLaCausa: some View {
        if imputable == true {
            Text("Se devuelve todo y, además, se paga una bonificación del 20 % a cada comprador (LFPC, art. 92 Bis).")
                .btRol(BtLetra.callout)
                .foregroundStyle(piel.bt.text2)
                .fixedSize(horizontal: false, vertical: true)
        } else if imputable == false {
            AdminEvTextoLargo(
                titulo: "Explica la causa ajena", texto: $justificacion, error: errorDeLaJustificacion,
                ayuda: "Un aviso de autoridad, un permiso, el clima. Mínimo 10 letras.", lineasMinimas: 3, lineasMaximas: 8,
                maximoDeLetras: 500)
        } else if intento {
            Text("Elige de quién es la causa.")
                .font(BtFuente.captionSemibold)
                .foregroundStyle(piel.bt.danger)
        }
    }

    // MARK: Paso 2 · impacto

    @ViewBuilder private var contenidoDelImpacto: some View {
        if let p = modelo.proyeccion {
            resumenDeLoElegido
            tarjetaDelImpacto(p)
            if p.ordenes == 0 {
                AdminV2Texto(texto: "No hay órdenes pagadas: solo se cancela el evento.")
            }
        }
        AdminV2Texto(texto: "Todavía no se cancela nada. Para hacerlo de verdad escribe el nombre del evento:")
        CampoBT(titulo: "Nombre del evento", texto: $escrito, corregir: false, ayuda: evento.titulo)
            .disabled(modelo.cancelando)
        BotonBT(titulo: "Cambiar el motivo", estilo: .texto) {
            volverAlMotivo()
        }
        .disabled(modelo.cancelando)
    }

    private var resumenDeLoElegido: some View {
        let colores: BtColores = piel.bt
        let causa: String = imputable == true ? "Del organizador" : "Causa ajena"
        let motivoLimpio: String = motivo.trimmingCharacters(in: .whitespacesAndNewlines)
        return AdminEvRiesgoCaja {
            Text("Motivo")
                .btRol(BtLetra.caption)
                .foregroundStyle(colores.text3)
            Text(motivoLimpio)
                .btRol(BtLetra.callout)
                .foregroundStyle(colores.text1)
                .fixedSize(horizontal: false, vertical: true)
            Text("Causa: \(causa)")
                .btRol(BtLetra.callout)
                .foregroundStyle(colores.text2)
        }
    }

    private func tarjetaDelImpacto(_ p: AdminEvProyeccion) -> some View {
        let colores: BtColores = piel.bt
        return AdminEvRiesgoCaja {
            Text("Esto es lo que pasaría")
                .btRol(BtLetra.callout)
                .foregroundStyle(colores.text2)
            AdminEvRiesgoFila(etiqueta: "Órdenes que se devuelven", valor: Formato.entero(p.ordenes))
            AdminEvRiesgoFila(etiqueta: "Dinero que se devuelve", valor: Formato.pesos(p.aDevolver, decimales: 2))
            if p.bonificacion > 0 {
                AdminEvRiesgoFila(
                    etiqueta: AdminEvRiesgoReglas.etiquetaDeLaBonificacion(tasa: p.tasaDeBonificacion),
                    valor: Formato.pesos(p.bonificacion, decimales: 2))
            }
            AdminEvRiesgoLinea()
            AdminEvRiesgoFila(etiqueta: "Total", valor: Formato.pesos(p.total, decimales: 2), fuerte: true)
        }
    }

    // MARK: Paso 3 · hecho

    @ViewBuilder private var contenidoDelResultado: some View {
        AdminV2Aviso(texto: "El evento quedó cancelado.", tipo: .exito)
        if let r = modelo.resultado {
            AdminEvRiesgoCaja {
                AdminEvRiesgoFila(
                    etiqueta: "Órdenes devueltas", valor: "\(Formato.entero(r.reembolsadas)) de \(Formato.entero(r.ordenes))")
                AdminEvRiesgoFila(etiqueta: "Dinero devuelto", valor: Formato.pesos(r.devuelto, decimales: 2))
                if r.bonificacion > 0 {
                    AdminEvRiesgoFila(etiqueta: "Bonificación", valor: Formato.pesos(r.bonificacion, decimales: 2))
                }
            }
            if !r.fallidas.isEmpty {
                AdminV2Aviso(texto: AdminEvRiesgoReglas.textoDeLasFallidas(r.fallidas.count), tipo: .aviso)
                AdminEvRiesgoLista(items: r.fallidas)
            }
        }
    }

    // MARK: Pie fijo

    @ViewBuilder private var pie: some View {
        switch modelo.paso {
        case .motivo:
            AdminEvPieFijo {
                if let f = modelo.fallo {
                    AdminV2Aviso(texto: f.mensaje, tipo: .error)
                }
                BotonBT(titulo: "Calcular el impacto", icono: "ph_chart_bar", cargando: modelo.calculando) {
                    calcular()
                }
            }
        case .impacto:
            AdminEvPieFijo {
                if let f = modelo.fallo {
                    AdminV2Aviso(texto: f.mensaje, tipo: .error)
                }
                if bloqueadoPorDuda {
                    BotonBT(titulo: "Cerrar y revisar el evento", estilo: .secundario) {
                        cerrar()
                    }
                } else {
                    if !nombreEscrito && !modelo.cancelando {
                        Text("Escribe el nombre del evento para poder cancelarlo.")
                            .btRol(BtLetra.callout)
                            .foregroundStyle(piel.bt.text2)
                            .fixedSize(horizontal: false, vertical: true)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    BotonBT(titulo: "Cancelar el evento", icono: "ph_calendar_x", cargando: modelo.cancelando, peligro: true) {
                        confirmando = true
                    }
                    .disabled(!puedeCancelar && !modelo.cancelando)
                }
            }
        case .hecho:
            AdminEvPieFijo {
                BotonBT(titulo: "Listo") {
                    cerrar()
                }
            }
        }
    }

    // MARK: Acciones

    /// «Calcular el impacto»: pide la proyección; no mueve dinero.
    private func calcular() {
        intento = true
        if falta != nil { return }
        let motivoElegido: String = motivo
        let causaElegida: Bool? = imputable
        let justificacionElegida: String = justificacion
        Task {
            await modelo.proyectar(motivo: motivoElegido, imputable: causaElegida, justificacion: justificacionElegida)
        }
    }

    private func volverAlMotivo() {
        modelo.volverAlMotivo()
        escrito = ""
        intento = false
    }

    /// Después de la confirmación fuerte. El modelo no manda `dryRun: false` si la proyección no vale o el nombre no coincide.
    private func cancelar() {
        let motivoElegido: String = motivo
        let causaElegida: Bool? = imputable
        let justificacionElegida: String = justificacion
        let nombreEscritoAhora: String = escrito
        Task {
            let hecho: AdminEvResultadoDeCancelacion? = await modelo.cancelar(
                motivo: motivoElegido, imputable: causaElegida, justificacion: justificacionElegida, escrito: nombreEscritoAhora)
            if hecho != nil { alCancelar() }
        }
    }
}
