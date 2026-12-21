import SwiftUI
import Observation

// MARK: Reglas puras de Entregar (se prueban sin dibujar nada: `TaquillaEntregarV2Tests`)

/// Las decisiones de Entregar que no dependen de la pantalla: cuándo se busca, cómo se llama cada botón de la orden y qué
/// líneas lleva su tarjeta.
enum TaquillaEntregarReglas {

    /// El servidor pide al menos 2 letras o números para buscar.
    static let minimoDeLetras: Int = 2

    /// Pausa corta entre la última letra y la búsqueda (350 ms): escribir «ana» no manda tres consultas.
    static let retardoDeBusquedaNs: UInt64 = 350_000_000

    /// Cuántos lugares se listan en la tarjeta; el resto se resume en «y N más».
    static let lugaresVisibles: Int = 6

    static let escaneoIlegible: String =
        "Ese código no es de una orden ni de un boleto de Black Ticket. Prueba con otro o escribe el folio."
    static let escaneoSinOrden: String =
        "No encontramos la orden de ese boleto. Revisa que sea de esta taquilla."

    /// El texto del campo sin espacios de más en las orillas.
    static func textoLimpio(_ consulta: String) -> String {
        return consulta.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// ¿Alcanza para buscar? Con menos de 2 letras o números el servidor no contesta.
    static func puedeBuscar(_ consulta: String) -> Bool {
        return textoLimpio(consulta).count >= minimoDeLetras
    }

    /// ¿Hay que lanzar una búsqueda sola por lo que se escribió? Sí si alcanza y no es lo mismo que ya se buscó.
    static func debeBuscar(consulta: String, ultimaBuscada: String) -> Bool {
        let q: String = textoLimpio(consulta)
        return q.count >= minimoDeLetras && q != ultimaBuscada
    }

    /// T4: «Reenviar boletos» si la compra tiene un correo de verdad (el servidor ya se los mandó una vez); si no hay
    /// correo, «Dar boleto» (por WhatsApp, por el menú de compartir o con el QR).
    static func tituloDeReenvio(tieneCorreo: Bool) -> String {
        return tieneCorreo ? "Reenviar boletos" : "Dar boleto"
    }

    static func tituloDeReenvio(_ orden: TaquillaOrden) -> String {
        return tituloDeReenvio(tieneCorreo: tieneCorreoDeVerdad(orden))
    }

    /// `TaquillaOrden.correo` ya excluye el correo de relleno de la taquilla; aquí solo se descarta el vacío.
    static func tieneCorreoDeVerdad(_ orden: TaquillaOrden) -> Bool {
        guard let correo = orden.correo else { return false }
        return !correo.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    /// Lo que necesita la hoja «Dar el boleto» de una orden ya cobrada.
    static func datosParaDar(_ orden: TaquillaOrden) -> TaquillaBoletoParaDar {
        return TaquillaBoletoParaDar(
            orderId: orden.id,
            folio: orden.folio,
            boletos: orden.boletos.count,
            total: orden.total,
            correo: orden.correo
        )
    }

    static func textoOrdenes(_ cantidad: Int) -> String {
        return cantidad == 1 ? "1 orden" : "\(cantidad) órdenes"
    }

    /// El título de la lista que se ve sin escribir nada: «Por entregar · 7 órdenes».
    static func textoPorEntregar(_ cantidad: Int) -> String {
        return "Por entregar · " + textoOrdenes(cantidad)
    }

    /// ¿La lista de «Por entregar» que acaba de llegar todavía vale? Solo si nadie pidió nada después (`serie`) y no hay
    /// algo escrito para buscar: una lista vieja nunca pisa una búsqueda nueva.
    static func vigenteLaListaPorEntregar(miSerie: Int, serieActual: Int, hayBusquedaEscrita: Bool) -> Bool {
        return miSerie == serieActual && !hayBusquedaEscrita
    }

    static func textoBoletos(_ cantidad: Int) -> String {
        return cantidad == 1 ? "1 boleto" : "\(cantidad) boletos"
    }

    /// «2 boletos · Admisión general». Si hay lugares marcados, solo la cantidad: los lugares van abajo, uno por renglón.
    static func resumenDeBoletos(_ orden: TaquillaOrden) -> String {
        if orden.boletos.isEmpty { return "Sin boletos" }
        let todosGenerales: Bool = orden.boletos.allSatisfy { (b: TaquillaBoleto) -> Bool in b.esGeneral }
        if todosGenerales {
            return TaquillaTextos.unir([textoBoletos(orden.boletos.count), "Admisión general"])
        }
        return textoBoletos(orden.boletos.count)
    }

    /// Un renglón por lugar marcado («Platea · fila A · asiento 1»), hasta `maximo`, y «y N más». Vacío si todos son de
    /// admisión general (el resumen ya lo dice).
    static func lugares(_ orden: TaquillaOrden, maximo: Int = TaquillaEntregarReglas.lugaresVisibles) -> [String] {
        if orden.boletos.isEmpty { return [] }
        let todosGenerales: Bool = orden.boletos.allSatisfy { (b: TaquillaBoleto) -> Bool in b.esGeneral }
        if todosGenerales { return [] }
        var lineas: [String] = []
        for boleto in orden.boletos.prefix(maximo) {
            lineas.append(boleto.esGeneral ? "Admisión general" : TaquillaEntregas.lugarLegible(boleto.lugar))
        }
        if orden.boletos.count > maximo {
            lineas.append("y \(orden.boletos.count - maximo) más")
        }
        return lineas
    }
}

// MARK: Modelo

/// Entregar: buscar una orden por folio, nombre o correo (escribiendo o con la cámara) y marcarla como entregada.
/// `POST taquilla/willcall/lookup` (hasta 20 órdenes de la organización) y `POST taquilla/willcall/fulfill`.
/// No necesita turno abierto: solo el cajero y, si lo hay, la terminal.
///
/// La búsqueda es mientras se escribe: con 2 letras o más y una pausa de 350 ms se consulta sola, y la lista anterior se
/// queda a la vista hasta que llega la nueva (no parpadea la pantalla vacía entre letra y letra).
@MainActor
@Observable
final class TaquillaEntregarModelo {

    var consulta = ""
    private(set) var estado: EstadoCarga<[TaquillaOrden]> = .inicial
    private(set) var terminoBuscado = ""
    private(set) var entregando: String?
    var paraEntregar: TaquillaOrden?
    var errorEntrega: String?
    /// «Solo la función de esta venta · Ver todas»: empieza filtrada y se quita con un toque.
    var soloFuncion = true
    /// Ids de las órdenes cuya entrega se confirmó en esta sesión de la app. La pantalla de «Cobrado» lo mira para dejar de
    /// ofrecer «Entregar boletos» y decir «Boletos entregados» (TQ3-05), aunque la orden no esté en una lista de búsqueda.
    private(set) var entregadas: Set<String> = []
    /// Una búsqueda va en camino (con o sin lista anterior a la vista).
    private(set) var enCurso = false
    /// El último fallo fue un 403: la cuenta no tiene permiso. Repetir la búsqueda no lo arregla.
    private(set) var sinPermiso = false
    /// La lista a la vista es «Por entregar» (lo que falta entregar de las próximas funciones, pedido sin escribir nada), no el
    /// resultado de una búsqueda. Igual que la taquilla web (`willcall`): con un servidor anterior no existe y queda el buscador.
    private(set) var esPorEntregar = false
    /// Lo leído con la cámara no sirvió (no es de una orden, o el boleto no tiene orden aquí). Se quita al escribir.
    var avisoDeEscaneo: String?

    @ObservationIgnored private var caja: TaquillaCaja?
    @ObservationIgnored private var serie = 0
    @ObservationIgnored private var tareaDePausa: Task<Void, Never>?

    /// El servidor pide al menos 2 letras o números.
    var puedeBuscar: Bool {
        return TaquillaEntregarReglas.puedeBuscar(consulta)
    }

    /// Hay una búsqueda en curso.
    var buscando: Bool {
        if enCurso { return true }
        if case .cargando = estado { return true }
        return false
    }

    func configurar(caja: TaquillaCaja) {
        self.caja = caja
    }

    var usuarioId: String { return caja?.usuarioId ?? "" }

    // MARK: Buscar

    /// Lo que se escribe en el campo: busca solo, con una pausa corta. Con menos de 2 letras quita los resultados y vuelve
    /// la instrucción. La vista lo llama en cada cambio de `consulta`.
    func consultaCambio() {
        avisoDeEscaneo = nil
        tareaDePausa?.cancel()
        tareaDePausa = nil
        if !puedeBuscar {
            // Con «Por entregar» a la vista y una letra suelta, la lista se queda: no parpadea a la instrucción y de vuelta.
            if esPorEntregar { return }
            serie += 1
            enCurso = false
            sinPermiso = false
            terminoBuscado = ""
            estado = .inicial
            Task { [weak self] in
                await self?.cargarPorEntregar()
            }
            return
        }
        guard TaquillaEntregarReglas.debeBuscar(consulta: consulta, ultimaBuscada: terminoBuscado) else { return }
        tareaDePausa = Task { [weak self] in
            try? await Task.sleep(nanoseconds: TaquillaEntregarReglas.retardoDeBusquedaNs)
            if Task.isCancelled { return }
            self?.lanzarBusqueda()
        }
    }

    /// La búsqueda corre en su propia tarea: si otra letra cancela la pausa, la consulta que ya salió no se corta a medias.
    private func lanzarBusqueda() {
        Task { [weak self] in
            await self?.buscar()
        }
    }

    /// «Buscar» (la lupa o Intro) y «Reintentar»: sin esperar la pausa y aunque el texto sea el mismo (refresca).
    func buscarYa() async {
        tareaDePausa?.cancel()
        tareaDePausa = nil
        await buscar()
    }

    func buscar() async {
        let q: String = TaquillaEntregarReglas.textoLimpio(consulta)
        guard q.count >= TaquillaEntregarReglas.minimoDeLetras else { return }
        guard let servicio = caja?.servicio else { return }
        serie += 1
        let mia = serie
        avisoDeEscaneo = nil
        sinPermiso = false
        terminoBuscado = q
        marcarBuscando()
        do {
            let ordenes = try await servicio.buscarOrdenes(q)
            if mia != serie { return }
            enCurso = false
            esPorEntregar = false
            estado = .listo(ordenes)
            caja?.notarSenal(sinSenal: false)
        } catch {
            if mia != serie { return }
            enCurso = false
            if esCancelacion(error) {
                if case .cargando = estado { estado = .inicial }
                return
            }
            let sinSenal = TaquillaErrores.esSinSenal(error)
            sinPermiso = (error as? ApiError)?.esSinPermiso ?? false
            caja?.notarSenal(sinSenal: sinSenal)
            estado = .fallo(
                mensaje: TaquillaErrores.aviso(error, porOmision: "No pudimos buscar. Inténtalo de nuevo."),
                sinSenal: sinSenal
            )
        }
    }

    /// Con una lista a la vista se queda ahí hasta que llegue la nueva; con la lista vacía o sin lista, se muestra «Buscando…».
    private func marcarBuscando() {
        enCurso = true
        let hayLista: Bool = !(estado.valor ?? []).isEmpty
        if !hayLista { estado = .cargando }
    }

    /// Jalar para actualizar repite la última búsqueda sin borrar la lista de pantalla.
    func actualizar() async {
        // Con una búsqueda en curso no se actualiza: subir `serie` descartaría su respuesta y, si esta
        // actualización se cancelara, el estado se quedaría en «Buscando…» para siempre.
        if buscando { return }
        if terminoBuscado.isEmpty {
            // Sin búsqueda: jalar vuelve a pedir «Por entregar» (si el servidor lo trae).
            await cargarPorEntregar()
            return
        }
        guard let servicio = caja?.servicio else { return }
        serie += 1
        let mia = serie
        do {
            let ordenes = try await servicio.buscarOrdenes(terminoBuscado)
            if mia != serie { return }
            esPorEntregar = false
            estado = .listo(ordenes)
        } catch {
            if mia != serie || esCancelacion(error) { return }
            if estado.valor == nil {
                estado = .fallo(
                    mensaje: TaquillaErrores.aviso(error, porOmision: "No pudimos buscar. Inténtalo de nuevo."),
                    sinSenal: TaquillaErrores.esSinSenal(error)
                )
            }
        }
    }

    func limpiar() {
        tareaDePausa?.cancel()
        tareaDePausa = nil
        serie += 1
        enCurso = false
        sinPermiso = false
        avisoDeEscaneo = nil
        consulta = ""
        terminoBuscado = ""
        esPorEntregar = false
        estado = .inicial
    }

    // MARK: Por entregar (sin escribir nada)

    /// Al abrir Entregar y al borrar la búsqueda: lo que falta entregar de las próximas funciones de la organización
    /// (`POST taquilla/willcall/lookup` con `q` vacío, hasta 20 órdenes). Sin esto el mostrador abría vacío y había que
    /// escribir para ver algo.
    ///  - Un servidor anterior contesta 400 a una consulta vacía: no es un error de la pantalla, queda el buscador de siempre.
    ///  - Sin señal o sin permiso tampoco se enseña un aviso aquí: nadie ha pedido nada todavía.
    ///  - Una lista que llega tarde no pisa lo escrito ni una búsqueda que salió después (`serie`).
    func cargarPorEntregar() async {
        if puedeBuscar || enCurso { return }
        switch estado {
        case .inicial:
            break
        case .listo:
            if !esPorEntregar { return }
        default:
            return
        }
        guard let servicio = caja?.servicio else { return }
        serie += 1
        let mia = serie
        do {
            let ordenes = try await servicio.buscarOrdenes("")
            let vigente: Bool = TaquillaEntregarReglas.vigenteLaListaPorEntregar(
                miSerie: mia, serieActual: serie, hayBusquedaEscrita: puedeBuscar)
            if !vigente { return }
            terminoBuscado = ""
            esPorEntregar = true
            estado = .listo(ordenes)
            caja?.notarSenal(sinSenal: false)
        } catch {
            if mia != serie || esCancelacion(error) { return }
            if TaquillaErrores.esSinSenal(error) { caja?.notarSenal(sinSenal: true) }
        }
    }

    // MARK: Cámara (T9)

    /// Lo que leyó la cámara. Un folio o código de boleto se escribe en el campo y se busca; un QR firmado de boleto se
    /// resuelve primero a su orden con `POST taquilla/scan`; lo demás avisa que no es de una orden.
    func aplicarEscaneo(_ leido: String) async {
        tareaDePausa?.cancel()
        tareaDePausa = nil
        avisoDeEscaneo = nil
        switch TaquillaEscaneo.interpretar(leido) {
        case .buscar(let texto):
            consulta = texto
            await buscar()
        case .boleto(let id):
            await resolverBoleto(id)
        case .ilegible:
            avisoDeEscaneo = TaquillaEntregarReglas.escaneoIlegible
            Haptica.aviso()
        }
    }

    /// El QR de un boleto trae su ID, no el folio de la orden: se le pregunta al servidor cuál es y se busca esa orden.
    private func resolverBoleto(_ id: String) async {
        guard let caja = self.caja, let servicio = caja.servicio else { return }
        serie += 1
        let mia = serie
        sinPermiso = false
        let previo: EstadoCarga<[TaquillaOrden]> = estado
        marcarBuscando()
        do {
            let resultado = try await servicio.escanear(terminalId: caja.terminal?.id, barcode: id)
            if mia != serie { return }
            enCurso = false
            guard let folio = resultado.textoParaBuscar else {
                estado = previo
                avisoDeEscaneo = TaquillaEntregarReglas.escaneoSinOrden
                Haptica.aviso()
                return
            }
            consulta = folio
            await buscar()
        } catch {
            if mia != serie { return }
            enCurso = false
            if esCancelacion(error) {
                estado = previo
                return
            }
            let codigo: Int = (error as? ApiError)?.codigo ?? 0
            if codigo == 400 || codigo == 404 {
                // «Ticket or order not found»: el boleto no es de esta organización o ya no existe. No es un fallo de la pantalla.
                estado = previo
                avisoDeEscaneo = TaquillaEntregarReglas.escaneoSinOrden
                Haptica.aviso()
                return
            }
            let sinSenal = TaquillaErrores.esSinSenal(error)
            sinPermiso = (error as? ApiError)?.esSinPermiso ?? false
            caja.notarSenal(sinSenal: sinSenal)
            estado = .fallo(
                mensaje: TaquillaErrores.aviso(error, porOmision: "No pudimos leer ese boleto. Inténtalo de nuevo."),
                sinSenal: sinSenal
            )
        }
    }

    // MARK: Entregar

    func pedirEntrega(_ orden: TaquillaOrden) {
        if orden.entregada { return }
        errorEntrega = nil
        paraEntregar = orden
    }

    func cancelarEntrega() {
        if entregando != nil { return }
        paraEntregar = nil
        errorEntrega = nil
    }

    /// Marca la orden como entregada. Si no se sabe si el servidor la registró, se dice y se pide buscarla otra vez.
    func confirmarEntrega() async {
        guard entregando == nil, let orden = paraEntregar else { return }
        guard let caja = self.caja, let servicio = caja.servicio, let uid = caja.usuarioId else {
            errorEntrega = "Todavía no está lista la sesión. Inténtalo de nuevo."
            return
        }
        entregando = orden.id
        errorEntrega = nil
        defer { entregando = nil }
        do {
            let r = try await servicio.entregar(orderId: orden.id, cajeroId: uid, terminalId: caja.terminal?.id)
            let cuando: String = r.entregadaEn ?? Formato.iso(Date())
            let quien: String = r.entregadaPor ?? uid
            marcarEntregada(orden.id, en: cuando, por: quien)
            entregadas.insert(orden.id)
            paraEntregar = nil
            caja.notarSenal(sinSenal: false)
            Haptica.exito()
        } catch {
            if esCancelacion(error) { return }
            let sinSenal = TaquillaErrores.esSinSenal(error)
            caja.notarSenal(sinSenal: sinSenal)
            if TaquillaErrores.esIncierto(error) {
                let causa = sinSenal ? "Sin señal. " : "El servidor no contestó bien. "
                errorEntrega = causa + "No sabemos si se registró la entrega: busca la orden otra vez para revisar antes de volver a intentar."
            } else {
                errorEntrega = TaquillaErrores.aviso(error, porOmision: "No se pudo registrar la entrega. Inténtalo de nuevo.")
            }
            Retroalimentacion.fallo()
        }
    }

    private func marcarEntregada(_ ordenId: String, en cuando: String, por quien: String) {
        guard case .listo(let ordenes) = estado else { return }
        var nuevas: [TaquillaOrden] = []
        for orden in ordenes {
            if orden.id == ordenId {
                nuevas.append(orden.conEntrega(en: cuando, por: quien))
            } else {
                nuevas.append(orden)
            }
        }
        estado = .listo(nuevas)
    }
}
