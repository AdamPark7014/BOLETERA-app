import SwiftUI

// M-ADMIN-2 (iOS) · Reembolsar una orden, total o una parte. Gemela de `ReembolsoHoja.kt` de Android.
//
// Lo que se puede devolver sale de lo cobrado menos lo ya devuelto y lo que va en camino (el API también lo revisa; aquí se avisa
// antes). Antes de mandar nada hay una confirmación fuerte: hay que escribir el importe. En producción el banco no devuelve el
// dinero por API: el reembolso queda «por cerrar» y se marca como completado en Reembolsos cuando el dinero ya salió del portal.
//
// Reglas del dinero:
//  · Se lee la orden al abrir y OTRA VEZ justo antes de mandar; si el importe ya no cabe, no se manda nada.
//  · El importe va siempre explícito (nunca «lo que decida el servidor»).
//  · Una llave de idempotencia por solicitud (`NegLlavesReembolso`). Nada se reintenta solo: si la respuesta no llega, la
//    persona decide, y reintentar usa la MISMA llave (el API contesta `replayed` con el reembolso que ya existía).
//  · La petición no depende de la hoja: cerrarla a media petición no pierde la respuesta (y mientras va en vuelo no se puede cerrar).

/// La orden que se va a reembolsar (lo mínimo para abrir la hoja; lo demás se lee del API).
struct NegOrdenParaReembolso: Identifiable, Equatable {
    let id: String
    let folio: String
    let titulo: String
}

/// Lo que se mandó cuando la respuesta se perdió: reintentar manda exactamente esto, con la misma llave.
struct NegEnvioPendiente: Equatable {
    let importe: Double
    let restante: Double
}

@MainActor
@Observable
final class NegReembolsoModelo {
    let ordenId: String
    let folio: String
    let titulo: String

    private(set) var orden: EstadoCarga<AdminOrdenDetalle> = .inicial
    var parcial = false
    var texto = ""
    var motivo: String = NegMotivos.lista[0].clave
    var nota = ""
    var escrito = ""
    var confirmando = false
    private(set) var enviando = false
    private(set) var desenlace: NegDesenlaceReembolso? = nil
    private(set) var terminado = false
    private(set) var pendiente: NegEnvioPendiente? = nil

    init(ordenId: String, folio: String, titulo: String) {
        self.ordenId = ordenId
        self.folio = folio
        self.titulo = titulo
    }

    // MARK: Lo que se ve

    var detalle: AdminOrdenDetalle? { orden.valor }
    var restante: Double { detalle.map { (d: AdminOrdenDetalle) -> Double in NegCalculoOrden.restante(d) } ?? 0 }
    var bloqueo: String? { detalle.flatMap { (d: AdminOrdenDetalle) -> String? in NegCalculoOrden.motivoDeBloqueo(d) } }
    var monto: NegMonto { NegImporte.interpretar(parcial ? texto : "", restante: restante) }
    var importe: Double { monto.importe ?? 0 }
    var puedeRevisar: Bool { monto.esValido && !enviando && pendiente == nil }
    var confirmaElImporte: Bool { NegImporte.confirmaElMonto(escrito, monto: importe) }

    /// El error del campo de importe: solo si la persona ya escribió algo.
    var errorDeImporte: String? {
        guard parcial, !texto.trimmingCharacters(in: .whitespaces).isEmpty else { return nil }
        if case .invalido(let motivo) = monto { return motivo }
        return nil
    }

    func cambioElModo() {
        desenlace = nil
    }

    // MARK: Leer la orden

    func cargar(_ servicio: NegServicio) async {
        if detalle == nil { orden = .cargando }
        do {
            orden = .listo(try await servicio.orden(id: ordenId))
        } catch {
            if esCancelacion(error) { return }
            if detalle != nil { return }
            orden = EstadoCarga<AdminOrdenDetalle>.desde(error)
        }
    }

    // MARK: Mandar

    /// Manda el reembolso. La tarea es de este modelo, no de la hoja: si la hoja se cierra, la respuesta se procesa igual.
    func enviar(servicio: NegServicio, alTerminar: @escaping (String, Bool) -> Void) {
        if enviando { return }
        let reintento: NegEnvioPendiente? = pendiente
        let elegido: Double = reintento?.importe ?? importe
        if elegido <= 0.004 { return }
        enviando = true
        desenlace = nil
        let textoDeImporte: String = parcial ? texto : ""
        let motivoElegido: String = motivo
        let notaElegida: String = nota
        Task {
            await ejecutar(
                servicio: servicio, reintento: reintento, elegido: elegido, textoDeImporte: textoDeImporte,
                motivo: motivoElegido, nota: notaElegida, alTerminar: alTerminar)
        }
    }

    private func ejecutar(
        servicio: NegServicio, reintento: NegEnvioPendiente?, elegido: Double, textoDeImporte: String,
        motivo: String, nota: String, alTerminar: @escaping (String, Bool) -> Void
    ) async {
        defer { enviando = false }
        var restanteDelEnvio: Double
        if let previo = reintento {
            // Reintento tras una respuesta perdida: se manda lo MISMO con la misma llave. No se compara con la orden de ahora
            // (si el primer envío sí quedó, la orden ya cambió) porque el API contesta el reembolso que ya existe.
            restanteDelEnvio = previo.restante
        } else {
            let fresca: AdminOrdenDetalle
            do {
                fresca = try await servicio.orden(id: ordenId)
            } catch {
                desenlace = .rechazado(
                    "No pudimos revisar la orden antes de mandar el reembolso, así que no se mandó nada. " + NegErrores.mensaje(error))
                return
            }
            let restanteFresco: Double = NegCalculoOrden.restante(fresca)
            let fresco: NegMonto = NegImporte.interpretar(textoDeImporte, restante: restanteFresco)
            orden = .listo(fresca)
            guard let importeFresco = fresco.importe, abs(importeFresco - elegido) <= 0.004 else {
                confirmando = false
                escrito = ""
                desenlace = .ordenCambio(
                    "La orden cambió mientras la revisabas: ahora se pueden devolver \(Formato.pesos(restanteFresco, decimales: 2)). Revisa y vuelve a intentarlo.")
                return
            }
            restanteDelEnvio = restanteFresco
        }
        let huella: String = NegLlavesReembolso.huella(importe: elegido, restante: restanteDelEnvio)
        let llave: String = NegLlavesReembolso.para(ordenId: ordenId, huella: huella)
        do {
            let r: NegResultadoReembolso = try await servicio.reembolsar(
                ordenId: ordenId, importe: elegido, motivo: motivo, nota: nota, llave: llave)
            NegLlavesReembolso.olvidar(ordenId: ordenId)
            pendiente = nil
            desenlace = .hecho(r)
            terminado = true
            alTerminar(r.repetido ? "Ese reembolso ya estaba registrado. " + r.aviso : r.aviso, true)
        } catch {
            let salida: NegDesenlaceReembolso = NegDesenlaceReembolso.deError(error)
            switch salida {
            case .dudoso:
                // La llave se queda: reintentar manda lo mismo y el API no devuelve dos veces.
                pendiente = NegEnvioPendiente(importe: elegido, restante: restanteDelEnvio)
            case .rechazado:
                NegLlavesReembolso.olvidar(ordenId: ordenId)
                pendiente = nil
                confirmando = false
                escrito = ""
            case .hecho, .ordenCambio:
                break
            }
            desenlace = salida
            if case .rechazado = salida {
                // Un 400, 404 o 409 suele ser que la orden cambió: se vuelve a leer para que lo que se ve sea lo de hoy.
                await cargar(servicio)
            }
        }
    }
}

@MainActor
struct NegReembolsoHoja: View {
    @Environment(\.api) private var api
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar

    @State private var modelo: NegReembolsoModelo
    let alTerminar: (String, Bool) -> Void

    init(orden: NegOrdenParaReembolso, alTerminar: @escaping (String, Bool) -> Void) {
        _modelo = State(initialValue: NegReembolsoModelo(ordenId: orden.id, folio: orden.folio, titulo: orden.titulo))
        self.alTerminar = alTerminar
    }

    private var servicio: NegServicio { NegServicio(api: api) }

    var body: some View {
        NegHojaMarco(
            titulo: "Reembolsar", subtitulo: "Orden \(modelo.folio) · \(modelo.titulo)", puedeCerrar: !modelo.enviando
        ) {
            cuerpo
        } pie: {
            pie
        }
        .interactiveDismissDisabled(modelo.enviando)
        .task { await modelo.cargar(servicio) }
        .onChange(of: modelo.terminado) { (_: Bool, nuevo: Bool) in
            if nuevo { cerrar() }
        }
        .hojaConfirmacion(
            $modelo.confirmando,
            titulo: "¿Reembolsar \(Formato.pesos(modelo.importe, decimales: 2))?",
            mensaje: "Orden \(modelo.folio) de \(modelo.titulo). Motivo: \(NegMotivos.etiqueta(modelo.motivo)). No se puede deshacer. Para confirmar, escribe el importe.",
            textoAccion: "Reembolsar \(Formato.pesos(modelo.importe, decimales: 2))",
            peligro: true,
            accionHabilitada: modelo.confirmaElImporte,
            alConfirmar: { modelo.enviar(servicio: servicio, alTerminar: alTerminar) },
            contenido: {
                CampoBT(
                    titulo: "Escribe \(Formato.pesos(modelo.importe, decimales: 2))", texto: $modelo.escrito, marcador: "0.00",
                    teclado: .decimalPad,
                    error: (!modelo.escrito.isEmpty && !modelo.confirmaElImporte) ? "No es el importe" : nil)
            })
    }

    // MARK: Cuerpo

    @ViewBuilder private var cuerpo: some View {
        switch modelo.orden {
        case .inicial, .cargando:
            EstadoCargandoView(texto: "Leyendo la orden…")
        case .fallo(let mensaje, let sinSenal):
            EstadoErrorView(mensaje: mensaje, sinSenal: sinSenal) { Task { await modelo.cargar(servicio) } }
        case .listo(let d):
            formulario(d)
        }
    }

    @ViewBuilder private func formulario(_ d: AdminOrdenDetalle) -> some View {
        cuentas(d)
        if let bloqueo = modelo.bloqueo {
            Text(bloqueo).btRol(BtLetra.body).foregroundStyle(piel.bt.text2)
        } else {
            seleccion
            avisoDeDesenlace
        }
    }

    private func cuentas(_ d: AdminOrdenDetalle) -> some View {
        NegTarjeta {
            NegFilaDato(titulo: "Cobrado", valor: Formato.pesos(NegCalculoOrden.cobrado(d) ?? 0, decimales: 2))
            if NegCalculoOrden.devuelto(d) > 0 {
                NegFilaDato(titulo: "Ya devuelto", valor: Formato.pesos(NegCalculoOrden.devuelto(d), decimales: 2), color: piel.bt.warn)
            }
            if NegCalculoOrden.enCamino(d) > 0 {
                NegFilaDato(titulo: "En camino, por cerrar", valor: Formato.pesos(NegCalculoOrden.enCamino(d), decimales: 2), color: piel.bt.warn)
            }
            Divider().overlay(piel.bt.hairline)
            NegFilaDato(titulo: "Se puede devolver", valor: Formato.pesos(NegCalculoOrden.restante(d), decimales: 2))
        }
    }

    @ViewBuilder private var seleccion: some View {
        if modelo.pendiente == nil {
            NegChips(opciones: [false, true], elegido: modelo.parcial, titulo: { (parte: Bool) -> String in parte ? "Una parte" : "Todo" }) {
                (parte: Bool) in
                modelo.parcial = parte
                modelo.cambioElModo()
            }
            .padding(.horizontal, -Esp.margen)
            if modelo.parcial {
                CampoBT(
                    titulo: "Importe a devolver", texto: $modelo.texto, marcador: "0.00", teclado: .decimalPad,
                    error: modelo.errorDeImporte, ayuda: "Máximo \(Formato.pesos(modelo.restante, decimales: 2))", prefijo: "$")
            }
            motivoYNota
            Text("El banco no devuelve el dinero solo: el reembolso queda «por cerrar» y se marca completado en Reembolsos cuando ya salió del portal de pagos.")
                .btRol(BtLetra.caption)
                .foregroundStyle(piel.bt.text2)
        } else if let p = modelo.pendiente {
            NegTarjeta {
                Text("Reembolso de \(Formato.pesos(p.importe, decimales: 2)) sin confirmar")
                    .btRol(BtLetra.bodyStrong).foregroundStyle(piel.bt.text1)
                Text("Reintentar manda lo mismo con la misma clave: si el primer envío sí quedó, no se devuelve dos veces.")
                    .btRol(BtLetra.caption).foregroundStyle(piel.bt.text2)
            }
        }
    }

    private var motivoYNota: some View {
        VStack(alignment: .leading, spacing: Esp.m) {
            Menu {
                ForEach(NegMotivos.lista, id: \.clave) { (m: (clave: String, etiqueta: String)) in
                    Button(m.etiqueta) { modelo.motivo = m.clave }
                }
            } label: {
                HStack(spacing: Esp.s) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Motivo").btRol(BtLetra.caption).foregroundStyle(piel.bt.text2)
                        Text(NegMotivos.etiqueta(modelo.motivo)).btRol(BtLetra.body).foregroundStyle(piel.bt.text1)
                    }
                    Spacer(minLength: 0)
                    IconoBT("ph_caret_down", tam: 16).foregroundStyle(piel.bt.text2)
                }
                .padding(.horizontal, Esp.m)
                .frame(maxWidth: .infinity, minHeight: BtTamano.campo, alignment: .leading)
                .background(piel.bt.surface3, in: RoundedRectangle(cornerRadius: BtRadio.sm, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: BtRadio.sm, style: .continuous).stroke(piel.bt.controlLine, lineWidth: 1))
            }
            .accessibilityLabel("Motivo: \(NegMotivos.etiqueta(modelo.motivo))")
            .accessibilityHint("Elige el motivo del reembolso")
            CampoBT(titulo: "Nota interna (opcional)", texto: $modelo.nota, marcador: "Por ejemplo: el cliente llamó")
        }
    }

    @ViewBuilder private var avisoDeDesenlace: some View {
        if let d = modelo.desenlace {
            switch d {
            case .rechazado(let t):
                BannerAviso(texto: t, tipo: .error)
            case .ordenCambio(let t):
                BannerAviso(texto: t, tipo: .aviso)
            case .dudoso(let t):
                BannerAviso(texto: t, tipo: .aviso)
            case .hecho:
                EmptyView()
            }
        }
    }

    // MARK: Pie

    @ViewBuilder private var pie: some View {
        if modelo.detalle != nil, modelo.bloqueo == nil {
            if let p = modelo.pendiente {
                BotonBT(
                    titulo: "Reintentar \(Formato.pesos(p.importe, decimales: 2))", icono: "ph_arrow_clockwise",
                    cargando: modelo.enviando, peligro: true
                ) {
                    modelo.enviar(servicio: servicio, alTerminar: alTerminar)
                }
                .disabled(modelo.enviando)
            } else {
                BotonBT(
                    titulo: modelo.monto.esValido
                        ? "Revisar reembolso de \(Formato.pesos(modelo.importe, decimales: 2))" : "Revisar reembolso",
                    cargando: modelo.enviando, peligro: true
                ) {
                    modelo.escrito = ""
                    modelo.confirmando = true
                }
                .disabled(!modelo.puedeRevisar)
            }
        }
    }
}

extension View {
    /// Presenta la hoja de reembolso de una orden. `alTerminar` recibe lo que hay que decirle a la persona y si salió bien; quien
    /// llama recarga su lista.
    func hojaReembolsoNegocio(
        _ orden: Binding<NegOrdenParaReembolso?>, alTerminar: @escaping (String, Bool) -> Void
    ) -> some View {
        sheet(item: orden) { (o: NegOrdenParaReembolso) in
            NegReembolsoHoja(orden: o, alTerminar: alTerminar)
        }
    }
}
