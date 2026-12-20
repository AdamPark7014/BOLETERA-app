import Foundation
import Observation
import SwiftUI

// El editor de un recinto: el mapa abierto, su historial (deshacer y rehacer), la propuesta de la IA que todavía no se aplica, el
// flujo de publicación y el trabajo largo en curso. Toda la lógica vive aquí; las pantallas solo la enseñan.
//
// Reglas del editor:
//  - Los cambios son LOCALES hasta que la persona toca «Guardar cambios» (un solo `PUT`). «Deshacer» y «Rehacer» recorren el historial.
//  - Crear con plantilla o con descripción GUARDA en el servidor y reemplaza el mapa: antes se confirma, y el mapa anterior queda
//    un paso atrás en el historial (deshacer lo trae de vuelta y «Guardar cambios» lo vuelve a subir).
//  - «Leer un plano» y el chat NO guardan: dejan una propuesta que se ve en el mapa y se aplica o se descarta.

/// Una propuesta de cambio que se ve en el mapa pero todavía no es del mapa.
struct PropuestaMapa {
    enum Origen { case chat, plano, plantilla, descripcion }

    var origen: Origen
    var doc: MapaDoc
    /// Lo que se hizo (frases en español) y lo que no se pudo.
    var hechas: [String]
    var omitidas: [String]
    /// Lo que la IA leyó del plano (una línea por zona); vacío en el chat.
    var leido: [String] = []
}

/// Un trabajo largo en curso, para enseñar un progreso honesto: qué se está haciendo y cuántos segundos van.
struct TrabajoMapa: Equatable {
    var titulo: String
    var detalle: String
    var inicio: Date
    /// ¿Se puede cancelar sin dejar nada a medias? Leer un plano y el chat sí; lo que guarda en el servidor, no.
    var cancelable: Bool
}

struct MensajeChat: Identifiable, Equatable {
    enum Autor { case persona, asistente }

    let id = UUID()
    var autor: Autor
    var texto: String
    var hechas: [String] = []
    var omitidas: [String] = []
    var error: Bool = false
}

@MainActor
@Observable
final class RecintoEditorModelo {
    let recinto: RecintoResumen
    @ObservationIgnored let servicio: RecintosServicio
    /// Los roles que pueden usar la IA y el flujo de publicación (los mismos que pueden entrar a Recintos).
    let puedeUsarIA: Bool

    // Carga
    private(set) var carga: EstadoCarga<Bool> = .inicial
    private(set) var capa: CapaMapa?
    private(set) var flujo: FlujoMapa?

    // Historial
    private(set) var historial: [MapaDoc] = []
    private(set) var indice: Int = 0
    private(set) var indiceGuardado: Int = 0
    /// Sube con cada cambio de lo que se ve; el lienzo reconstruye su dibujo solo cuando cambia.
    private(set) var revision: Int = 0
    /// Sube cuando el lienzo debe volver a encuadrar todo (se abrió otro mapa o llegó una propuesta nueva).
    private(set) var encuadre: Int = 0
    static let maxHistorial = 40

    // Lo que se ve y se hace
    var seleccion: String?
    private(set) var propuesta: PropuestaMapa?
    private(set) var trabajo: TrabajoMapa?
    private(set) var guardando = false
    var mensaje: MensajeHoja?

    // Chat
    private(set) var mensajes: [MensajeChat] = []
    private(set) var pensando = false
    private(set) var inicioPensando: Date?
    @ObservationIgnored private var tareaIA: Task<Void, Never>?

    init(recinto: RecintoResumen, servicio: RecintosServicio, puedeUsarIA: Bool) {
        self.recinto = recinto
        self.servicio = servicio
        self.puedeUsarIA = puedeUsarIA
    }

    // MARK: Lo que se ve

    var docActual: MapaDoc? { historial.indices.contains(indice) ? historial[indice] : nil }
    /// El mapa que se dibuja: la propuesta si hay una; si no, el actual.
    var docVisible: MapaDoc? { propuesta?.doc ?? docActual }
    var sucio: Bool { docActual != nil && indice != indiceGuardado }
    var puedeDeshacer: Bool { propuesta == nil && indice > 0 }
    var puedeRehacer: Bool { propuesta == nil && indice < historial.count - 1 }
    var tieneMapa: Bool { docActual != nil }
    var estado: EstadoMapaRecinto { flujo?.estado ?? capa?.estado ?? recinto.estado }
    var ocupado: Bool { trabajo != nil || guardando }

    var zonaSeleccionada: SeccionDoc? {
        guard let id = seleccion else { return nil }
        return docVisible?.seccion(id: id)
    }

    /// La tarjeta del recinto tal como quedó (estado, versión, lugares): la lista la refleja sin volver a pedirla.
    var resumen: RecintoResumen {
        var r = recinto
        if let c = capa {
            if !c.layoutId.isEmpty { r.layoutId = c.layoutId }
            r.version = c.version
            r.actualizado = c.actualizado
            if let d = c.doc {
                r.capacidad = d.totalLugares
                r.zonas = d.secciones.count
            }
        }
        r.estado = estado
        return r
    }

    /// «Salir sin guardar»: el mapa vuelve a lo último que se guardó.
    func descartarCambios() {
        propuesta = nil
        seleccion = nil
        if historial.indices.contains(indiceGuardado) {
            indice = indiceGuardado
            revision += 1
        } else {
            Task { await cargar() }
        }
    }

    // MARK: Cargar

    func cargar() async {
        if case .listo = carga {} else { carga = .cargando }
        do {
            let nueva = try await servicio.cargarCapa(recinto.id)
            capa = nueva
            historial = nueva.doc.map { (d: MapaDoc) -> [MapaDoc] in [d] } ?? []
            indice = 0
            indiceGuardado = 0
            propuesta = nil
            seleccion = nil
            revision += 1
            encuadre += 1
            carga = .listo(nueva.doc != nil)
            await recargarFlujo()
        } catch {
            if esCancelacion(error) { return }
            carga = EstadoCarga<Bool>.desde(error)
        }
    }

    func recargarFlujo() async {
        guard capa?.doc != nil else {
            flujo = nil
            return
        }
        flujo = try? await servicio.flujo(recinto.id)
    }

    // MARK: Historial

    /// Un cambio nuevo: corta lo que se podía rehacer y lo pone al final.
    func aplicar(_ nuevo: MapaDoc) {
        guard indice < historial.count else {
            historial = [nuevo]
            indice = 0
            indiceGuardado = -1
            revision += 1
            return
        }
        historial = Array(historial.prefix(indice + 1)) + [nuevo]
        indice = historial.count - 1
        if historial.count > Self.maxHistorial {
            let sobra = historial.count - Self.maxHistorial
            historial.removeFirst(sobra)
            indice -= sobra
            indiceGuardado -= sobra
        }
        if indiceGuardado >= historial.count { indiceGuardado = -1 }
        revision += 1
    }

    func deshacer() {
        guard puedeDeshacer else { return }
        indice -= 1
        revision += 1
        validarSeleccion()
    }

    func rehacer() {
        guard puedeRehacer else { return }
        indice += 1
        revision += 1
        validarSeleccion()
    }

    private func validarSeleccion() {
        if let id = seleccion, docVisible?.seccion(id: id) == nil { seleccion = nil }
    }

    // MARK: Cambios directos a una zona

    func editarZona(id: String, _ cambio: (inout SeccionDoc) -> Void) {
        guard var doc = docActual, let i = doc.indice(id: id) else { return }
        var zona = doc.secciones[i]
        let antes = zona
        cambio(&zona)
        if zona.nombre != antes.nombre {
            zona.nombre = zona.nombre.trimmingCharacters(in: .whitespacesAndNewlines)
            if zona.nombre.isEmpty { zona.nombre = antes.nombre }
            if zona.nombre != antes.nombre { zona.slug = MotorMapa.slugify(zona.nombre) }
        }
        doc.secciones[i] = zona
        doc = MotorMapa.slugsUnicos(doc)
        aplicar(doc)
    }

    // MARK: Guardar

    func guardar() async {
        guard let doc = docActual, !guardando else { return }
        guardando = true
        defer { guardando = false }
        do {
            let nueva = try await servicio.guardar(recinto.id, doc: doc)
            aceptarGuardado(nueva)
            mensaje = MensajeHoja.exito("Mapa guardado", detalle: "Quedó como borrador. Cuando esté listo, envíalo a revisión desde «Estado».")
            await recargarFlujo()
        } catch {
            if esCancelacion(error) { return }
            mensaje = MensajeHoja.error(textoDeGuardado(error), titulo: "No se guardó el mapa")
        }
    }

    private func textoDeGuardado(_ error: Error) -> String {
        if let api = error as? ApiError, api.esSinPermiso || api.codigo == 403 {
            // El API bloquea cambios que borrarían lugares ya vendidos (`salesLocked`).
            if let cuerpo = api.cuerpo, let j = (try? JSONSerialization.jsonObject(with: cuerpo)) as? [String: Any],
               let razones = j["reasons"] as? [Any], !razones.isEmpty {
                let lista = razones.prefix(3).map { (r: Any) -> String in MapaJSON.texto(r) }.filter { (t: String) -> Bool in !t.isEmpty }
                if !lista.isEmpty { return lista.joined(separator: "\n") }
            }
        }
        return mensajeDe(error)
    }

    /// Lo que el servidor devolvió ya es la verdad guardada.
    private func aceptarGuardado(_ nueva: CapaMapa) {
        capa = nueva
        if let doc = nueva.doc, historial.indices.contains(indice) {
            historial[indice] = doc
        }
        indiceGuardado = indice
        revision += 1
    }

    // MARK: Crear el mapa

    /// Tras una creación que guarda en el servidor: el mapa anterior queda un paso atrás para poder deshacer.
    private func reemplazarGuardado(con nueva: CapaMapa) {
        guard let doc = nueva.doc else { return }
        let previo = docActual
        capa = nueva
        propuesta = nil
        seleccion = nil
        if let previo {
            historial = [previo, doc]
            indice = 1
            indiceGuardado = 1
        } else {
            historial = [doc]
            indice = 0
            indiceGuardado = 0
        }
        revision += 1
        encuadre += 1
        carga = .listo(true)
    }

    func crearConPlantilla(_ plantilla: PlantillaRecinto, capacidad: Int) {
        guard trabajo == nil else { return }
        tareaIA?.cancel()
        tareaIA = Task { [weak self] in
            guard let self else { return }
            await self.correr(
                TrabajoMapa(
                    titulo: "Armando el mapa de \(plantilla.titulo.lowercased())",
                    detalle: "Se dibujan las zonas y los \(MotorMapa.numero(capacidad)) lugares. Puede tardar unos segundos.",
                    inicio: Date(), cancelable: true)
            ) { [servicio = self.servicio, recinto = self.recinto] () async throws -> ResultadoCreacion in
                try await servicio.desdePlantilla(recinto.id, plantilla: plantilla, capacidad: capacidad)
            } alTerminar: { [weak self] (resultado: ResultadoCreacion) in
                self?.recibir(resultado, origen: .plantilla, queEs: "Mapa de \(plantilla.titulo.lowercased())")
            }
        }
    }

    func crearDescribiendo(_ texto: String) {
        guard trabajo == nil else { return }
        tareaIA?.cancel()
        tareaIA = Task { [weak self] in
            guard let self else { return }
            await self.correr(
                TrabajoMapa(
                    titulo: "Leyendo tu descripción",
                    detalle: "La IA entiende cómo es la sala y el motor dibuja los lugares. Suele tardar de 10 a 25 segundos.",
                    inicio: Date(), cancelable: true)
            ) { [servicio = self.servicio, recinto = self.recinto] () async throws -> ResultadoCreacion in
                try await servicio.describir(recinto.id, texto: texto)
            } alTerminar: { [weak self] (resultado: ResultadoCreacion) in
                self?.recibir(resultado, origen: .descripcion, queEs: "Mapa según tu descripción")
            }
        }
    }

    /// Lo que contestó el servidor al crear: una propuesta sin guardar (la normal) o, con un servidor viejo, el mapa ya guardado.
    private func recibir(_ resultado: ResultadoCreacion, origen: PropuestaMapa.Origen, queEs: String) {
        switch resultado {
        case .propuesta(let doc):
            seleccion = nil
            propuesta = PropuestaMapa(
                origen: origen, doc: doc,
                hechas: ["\(queEs) con \(doc.secciones.count) zonas y \(MotorMapa.numero(doc.totalLugares)) lugares"], omitidas: [])
            revision += 1
            encuadre += 1
        case .guardado(let capa):
            reemplazarGuardado(con: capa)
            mensaje = MensajeHoja.exito("Mapa creado", detalle: "Revísalo, ajústalo con la IA y publícalo cuando esté listo.")
            Task { await recargarFlujo() }
        }
    }

    func leerPlano(_ plano: PlanoListo, capacidad: Int, notas: String) {
        guard trabajo == nil else { return }
        tareaIA?.cancel()
        tareaIA = Task { [weak self] in
            guard let self else { return }
            await self.correr(
                TrabajoMapa(
                    titulo: "Leyendo tu plano",
                    detalle: "La IA identifica el escenario y las zonas, y el motor dibuja todos los lugares. Tarda de 15 a 40 segundos.",
                    inicio: Date(), cancelable: true)
            ) { [servicio = self.servicio, recinto = self.recinto] () async throws -> PropuestaPlano in
                try await servicio.leerPlano(recinto.id, archivo: plano.archivo, capacidad: capacidad, notas: notas)
            } alTerminar: { [weak self] (resultado: PropuestaPlano) in
                self?.seleccion = nil
                self?.propuesta = PropuestaMapa(
                    origen: .plano, doc: resultado.doc,
                    hechas: ["Mapa nuevo con \(resultado.doc.secciones.count) zonas y \(MotorMapa.numero(resultado.doc.totalLugares)) lugares"],
                    omitidas: [], leido: resultado.zonas)
                self?.revision += 1
                self?.encuadre += 1
            }
        }
    }

    /// Corre un trabajo largo con su cartel de progreso. El error se dice en una hoja; cancelar no es un error.
    private func correr<T>(
        _ cartel: TrabajoMapa, _ trabajoAsync: () async throws -> T, alTerminar: (T) -> Void
    ) async {
        trabajo = cartel
        defer { trabajo = nil }
        do {
            let resultado = try await trabajoAsync()
            if Task.isCancelled { return }
            alTerminar(resultado)
        } catch {
            if esCancelacion(error) { return }
            mensaje = MensajeHoja.error(textoDeIA(error), titulo: "No se pudo crear el mapa")
        }
    }

    func cancelarTrabajo() {
        tareaIA?.cancel()
        tareaIA = nil
    }

    private func textoDeIA(_ error: Error) -> String {
        if let api = error as? ApiError {
            if api.codigo == 503 {
                return api.mensajeServidor.map { (m: String) -> String in m.isEmpty ? api.mensaje : m } ?? api.mensaje
            }
            if api.codigo == 429 { return "Pediste muchas lecturas seguidas. Espera un minuto e inténtalo otra vez." }
        }
        return mensajeDe(error)
    }

    // MARK: Propuesta de la IA

    func aplicarPropuesta() {
        guard let p = propuesta else { return }
        aplicar(p.doc)
        propuesta = nil
        seleccion = nil
        if p.origen != .chat { encuadre += 1 }
        mensajes.append(MensajeChat(autor: .asistente, texto: "Listo, lo apliqué al mapa. Recuerda guardar los cambios."))
    }

    func descartarPropuesta() {
        guard let p = propuesta else { return }
        propuesta = nil
        revision += 1
        if p.origen != .chat { encuadre += 1 }
        validarSeleccion()
    }

    // MARK: Chat

    var turnos: [(rol: String, texto: String)] {
        mensajes.filter { (m: MensajeChat) -> Bool in !m.error }.map { (m: MensajeChat) -> (rol: String, texto: String) in
            (rol: m.autor == .persona ? "user" : "assistant", texto: m.texto)
        }
    }

    func enviarChat(_ texto: String) {
        let limpio = texto.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !limpio.isEmpty, !pensando, let base = propuesta?.doc ?? docActual else { return }
        let previos = turnos
        mensajes.append(MensajeChat(autor: .persona, texto: limpio))
        pensando = true
        inicioPensando = Date()
        tareaIA?.cancel()
        tareaIA = Task { [weak self] in
            guard let self else { return }
            do {
                let respuesta = try await self.servicio.editarConIA(
                    self.recinto.id, mensaje: limpio, zonas: MotorMapa.resumenParaIA(base), historial: previos)
                if Task.isCancelled { return }
                let resultado = MotorMapa.aplicar(base, respuesta.ops)
                if resultado.huboCambio {
                    let previas: [String] = self.propuesta?.hechas ?? []
                    self.propuesta = PropuestaMapa(
                        origen: .chat, doc: resultado.doc, hechas: previas + resultado.hechas, omitidas: resultado.omitidas)
                    self.revision += 1
                    if let id = self.seleccion, resultado.doc.seccion(id: id) == nil { self.seleccion = nil }
                }
                var texto = respuesta.respuesta
                if texto.isEmpty { texto = resultado.huboCambio ? "Esto cambiaría el mapa:" : "No encontré qué cambiar con eso." }
                self.mensajes.append(MensajeChat(
                    autor: .asistente, texto: texto, hechas: resultado.hechas, omitidas: resultado.omitidas))
            } catch {
                if !esCancelacion(error) {
                    self.mensajes.append(MensajeChat(autor: .asistente, texto: self.textoDeIA(error), error: true))
                }
            }
            self.pensando = false
            self.inicioPensando = nil
        }
    }

    func cancelarChat() {
        tareaIA?.cancel()
        tareaIA = nil
        if pensando {
            pensando = false
            inicioPensando = nil
            mensajes.append(MensajeChat(autor: .asistente, texto: "Cancelado. El mapa no cambió.", error: true))
        }
    }

    // MARK: Flujo de publicación

    func hacer(_ accion: AccionFlujo) async -> Bool {
        guard !sucio else {
            mensaje = MensajeHoja(tipo: .aviso, titulo: "Guarda primero", detalle: "Tienes cambios sin guardar. Guárdalos y luego «\(accion.titulo)».")
            return false
        }
        do {
            flujo = try await servicio.hacer(accion, recintoId: recinto.id)
            capa?.estado = flujo?.estado ?? .borrador
            revision += 1
            return true
        } catch {
            if !esCancelacion(error) { mensaje = MensajeHoja.error(textoDeFlujo(error), titulo: "No se pudo \(accion.titulo.lowercased())") }
            return false
        }
    }

    func restaurar(_ version: VersionMapa) async -> Bool {
        do {
            flujo = try await servicio.restaurar(recinto.id, version: version)
            await cargar()
            return true
        } catch {
            if !esCancelacion(error) { mensaje = MensajeHoja.error(textoDeFlujo(error), titulo: "No se pudo restaurar") }
            return false
        }
    }

    /// El API valida la geometría al enviar a revisión o publicar y contesta con `issues`: se enseñan en español, sin técnico.
    private func textoDeFlujo(_ error: Error) -> String {
        if let api = error as? ApiError, let cuerpo = api.cuerpo,
           let j = (try? JSONSerialization.jsonObject(with: cuerpo)) as? [String: Any] {
            var lineas: [String] = []
            for clave in ["issues", "reasons"] {
                for v in (j[clave] as? [Any]) ?? [] {
                    if let t = v as? String { lineas.append(t) } else if let o = v as? [String: Any] {
                        let m = MapaJSON.texto(o["message"])
                        if !m.isEmpty { lineas.append(m) }
                    }
                }
            }
            if !lineas.isEmpty { return Array(lineas.prefix(4)).joined(separator: "\n") }
        }
        return mensajeDe(error)
    }
}

/// Los editores abiertos en esta sesión: si la persona sale de un recinto con cambios sin guardar (por ejemplo, deslizando hacia
/// atrás) y vuelve a entrar, encuentra su trabajo donde lo dejó.
@MainActor
final class AlmacenEditores {
    private var porRecinto: [String: RecintoEditorModelo] = [:]

    func editor(para recinto: RecintoResumen, servicio: RecintosServicio, puedeUsarIA: Bool) -> RecintoEditorModelo {
        if let existente = porRecinto[recinto.id] { return existente }
        let nuevo = RecintoEditorModelo(recinto: recinto, servicio: servicio, puedeUsarIA: puedeUsarIA)
        porRecinto[recinto.id] = nuevo
        return nuevo
    }

    func existente(_ id: String) -> RecintoEditorModelo? { porRecinto[id] }
}
