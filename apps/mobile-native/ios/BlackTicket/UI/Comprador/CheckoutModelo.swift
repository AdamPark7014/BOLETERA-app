import Observation
import SwiftUI

/// En qué punto del pago va la persona.
enum CheckoutFase: Equatable {
    /// Llenando datos; todavía no se crea la orden.
    case editando
    /// Consultando al servidor si la orden ya se pagó.
    case verificando
    /// La orden existe y falta pagar en el banco o con otro medio: se pregunta «¿Ya pagaste?».
    case pendiente
    /// SPEI u OXXO: se muestra la referencia para pagar fuera de la app.
    case referencia
    /// Pagada.
    case pagado
}

/// Pantalla de pago: datos, tipos de boleto, método, total del servidor y cobro.
/// Port de Android: `CheckoutScreen.kt`, `cotizar` y `pagar` de `MainActivity.kt`.
/// Reglas: el total sale SIEMPRE de `pricing/calculate-cart`; la llave de la orden se crea una vez por
/// intento y se reutiliza si se reintenta; un toque doble no cobra dos veces.
@MainActor
@Observable
final class CheckoutModelo {

    let apartado: CompraApartado
    let metodos: [String]

    // Datos de quien compra
    var nombre = ""
    var correo = ""
    var celular = ""
    /// Los datos vinieron completos y válidos de la cuenta: se enseñan en una línea y no en tres campos (se pueden cambiar).
    private(set) var datosDeCuenta = false

    // Cómo paga
    var metodo: String
    var mensualidades = 1
    /// Boletos con descuento por tipo de comprador: id del tipo -> cuántos.
    private(set) var seleccion: [String: Int] = [:]

    // Reloj del apartado
    private(set) var segundos: Int?
    private(set) var vencidoPorServidor = false

    // Cotización
    private(set) var cotizacion: CotizacionCarrito?
    private(set) var cotizacionClave: String?
    private(set) var cotizando = false
    private(set) var errorCotizacion: String?

    // Cobro
    private(set) var fase: CheckoutFase = .editando
    private(set) var procesando = false
    private(set) var orden: OrdenCreada?
    private(set) var errorPago: String?
    private(set) var avisoPago: String?
    private(set) var urlBanco: URL?
    var mostrarBanco = false

    @ObservationIgnored private var llave = CompraLlaveIntento()
    @ObservationIgnored private var prellenado = false
    @ObservationIgnored private var generacionCotizacion = 0
    @ObservationIgnored private var yaCotizo = false
    @ObservationIgnored private var verificandoAhora = false

    init(apartado: CompraApartado) {
        self.apartado = apartado
        self.metodos = CompraMetodos.disponibles(apartado.config.methods)
        self.metodo = CompraMetodos.inicial(apartado.config.methods)
        self.segundos = CompraReloj.segundosRestantes(expiraEn: apartado.expiresAt)
    }

    // MARK: Lo que se ve

    var opcionesTipo: [OpcionTipo] {
        TiposComprador.paraZona(evento: apartado.evento, oferta: apartado.oferta)
    }

    var avisoTipos: String? {
        TiposComprador.validar(cantidad: apartado.cantidad, tipos: apartado.evento.buyerTypes, seleccion: seleccion)
    }

    var claveCotizacion: String { CheckoutLogica.claveSeleccion(seleccion) }

    /// Hay un total del servidor y es de la elección que está en pantalla.
    var hayTotal: Bool {
        cotizacion != nil && cotizacionClave == claveCotizacion && !cotizando
    }

    var total: Double? { hayTotal ? cotizacion?.total : nil }

    var vencido: Bool {
        orden == nil && (vencidoPorServidor || CompraReloj.haVencido(segundos))
    }

    var datosCompletos: Bool {
        CompraFormulario.completo(nombre: nombre, correo: correo, celular: celular)
    }

    var erroresFormulario: CompraFormulario.Errores {
        CompraFormulario.validar(nombre: nombre, correo: correo, celular: celular)
    }

    var bloqueo: CheckoutLogica.Bloqueo {
        CheckoutLogica.bloqueo(
            vencido: vencido,
            hayTotal: hayTotal,
            avisoTipos: avisoTipos,
            datosCompletos: datosCompletos,
            procesando: procesando
        )
    }

    var puedePagar: Bool { fase == .editando && bloqueo == .ninguno }

    var muestraMsi: Bool {
        CompraMetodos.muestraMsi(metodo: metodo, total: total, minimo: apartado.config.msiMinTotal)
    }

    // MARK: Datos

    /// Rellena nombre, correo y celular con los de la cuenta, una sola vez.
    func prellenar(usuario: Usuario?) {
        guard !prellenado else { return }
        prellenado = true
        guard let usuario else { return }
        if nombre.isEmpty { nombre = usuario.nombreCompleto ?? "" }
        if correo.isEmpty { correo = usuario.email }
        if celular.isEmpty { celular = usuario.phone ?? "" }
        datosDeCuenta = CompraFormulario.completo(nombre: nombre, correo: correo, celular: celular)
    }

    /// Con qué paga, en una frase: va junto al botón «Pagar».
    var resumenDePago: String {
        CheckoutLogica.resumenDePago(metodo: metodo, mensualidades: mensualidades)
    }

    // MARK: Reloj

    /// Actualiza los segundos que quedan cada segundo, hasta que venza o se cree la orden.
    func correrReloj() async {
        while !Task.isCancelled {
            segundos = CompraReloj.segundosRestantes(expiraEn: apartado.expiresAt)
            if orden != nil { return }
            if CompraReloj.haVencido(segundos) {
                Haptica.aviso()
                return
            }
            do {
                try await Task.sleep(nanoseconds: 1_000_000_000)
            } catch {
                return
            }
        }
    }

    // MARK: Tipos de boleto

    func cambiarTipo(_ tipo: TipoComprador, delta: Int) {
        let actual = seleccion[tipo.id] ?? 0
        let tope = TiposComprador.maximoPara(cantidad: apartado.cantidad, tipo: tipo, seleccion: seleccion)
        let nuevo = min(max(0, actual + delta), max(0, tope))
        if nuevo == actual { return }
        if nuevo == 0 {
            seleccion[tipo.id] = nil
        } else {
            seleccion[tipo.id] = nuevo
        }
        Haptica.toque(.light)
    }

    func cantidadDe(_ tipo: TipoComprador) -> Int { seleccion[tipo.id] ?? 0 }

    func topeDe(_ tipo: TipoComprador) -> Int {
        TiposComprador.maximoPara(cantidad: apartado.cantidad, tipo: tipo, seleccion: seleccion)
    }

    // MARK: Cotizar

    /// Pide el total al servidor. Con cambios seguidos en los tipos espera 250 ms antes de preguntar y
    /// descarta respuestas viejas. Si la elección no vale (el servidor la rechazaría) no pregunta.
    func cotizar(api: ApiComprador) async {
        if yaCotizo {
            do {
                try await Task.sleep(nanoseconds: CheckoutLogica.esperaCotizacionMs * 1_000_000)
            } catch {
                return
            }
        }
        yaCotizo = true
        generacionCotizacion += 1
        let mia = generacionCotizacion
        let clave = claveCotizacion
        if avisoTipos != nil {
            cotizacion = nil
            cotizacionClave = nil
            errorCotizacion = nil
            cotizando = false
            return
        }
        cotizando = true
        errorCotizacion = nil
        do {
            let resultado = try await api.cotizar(
                eventId: apartado.evento.id,
                offerId: apartado.oferta.id,
                cantidad: apartado.cantidad,
                seleccion: seleccion
            )
            if Task.isCancelled || mia != generacionCotizacion { return }
            cotizacion = resultado
            cotizacionClave = clave
            cotizando = false
        } catch {
            if esCancelacion(error) || mia != generacionCotizacion { return }
            cotizacion = nil
            cotizacionClave = nil
            errorCotizacion = mensajeDe(error)
            cotizando = false
        }
    }

    // MARK: Pagar

    /// Crea la orden. El estado `procesando` se pone antes de cualquier espera: un segundo toque no pasa.
    @discardableResult
    func pagar(api: ApiComprador) async -> Bool {
        guard !procesando, puedePagar else { return false }
        procesando = true
        errorPago = nil
        avisoPago = nil
        defer { procesando = false }

        let tipos = TiposComprador.lineas(offerId: apartado.oferta.id, seleccion: seleccion)
        let meses = CompraMetodos.mensualidadesAEnviar(
            metodo: metodo,
            elegidas: mensualidades,
            total: total,
            minimo: apartado.config.msiMinTotal
        )
        let huella = CompraLlaveIntento.calcularHuella(
            holdIds: apartado.holdIds,
            metodo: metodo,
            mensualidades: meses,
            tipos: tipos,
            nombre: nombre,
            correo: correo,
            celular: celular
        )
        let claveOrden = llave.llavePara(huella: huella)
        let celularLimpio = celular.trimmingCharacters(in: .whitespacesAndNewlines)
        do {
            let creada = try await api.crearOrden(
                eventId: apartado.evento.id,
                holdIds: apartado.holdIds,
                offerId: apartado.oferta.id,
                nombre: nombre,
                correo: correo,
                celular: celularLimpio.isEmpty ? nil : celularLimpio,
                metodo: metodo,
                mensualidades: meses,
                tipos: tipos,
                llaveIdempotencia: claveOrden
            )
            orden = creada
            await seguir(creada, api: api)
            return true
        } catch {
            if esCancelacion(error) { return false }
            if CompraTextos.esApartadoVencido(error) {
                vencidoPorServidor = true
                errorPago = "El apartado venció. Vuelve al evento para elegir otra vez."
            } else {
                errorPago = mensajeDe(error)
            }
            Haptica.error()
            return false
        }
    }

    private func seguir(_ creada: OrdenCreada, api: ApiComprador) async {
        switch CompraSiguientePaso.desde(creada) {
        case .abrirBanco(let url):
            urlBanco = url
            fase = .pendiente
            // Con el API en modo demo y una compilación de pruebas, la liga del banco apunta a una web local que no
            // existe en el simulador: no se abre sola. «Volver al banco» sigue ahí y «Simular pago» confirma la orden.
            mostrarBanco = !CompraDemoRonda8.omiteElBanco(
                esDebug: CompraDemoRonda8.esCompilacionDebug, demoDelApi: apartado.config.demo
            )
        case .mostrarReferencia:
            fase = .referencia
        case .confirmar:
            await verificar(api: api, intentos: CheckoutLogica.intentosVerificacion, silencioso: false)
        }
    }

    /// Se cerró la hoja del banco: se revisa una vez si ya quedó pagada.
    func bancoCerrado(api: ApiComprador) async {
        guard fase == .pendiente else { return }
        await verificar(api: api, intentos: 1, silencioso: true)
    }

    func reabrirBanco() {
        guard urlBanco != nil else { return }
        mostrarBanco = true
    }

    /// «Simular pago»: solo en compilaciones de pruebas, con el API en modo demo y la orden esperando el pago.
    var puedeSimularPago: Bool {
        CompraDemoRonda8.puedeSimular(
            esDebug: CompraDemoRonda8.esCompilacionDebug, demoDelApi: apartado.config.demo, fase: fase
        )
    }

    #if DEBUG
    /// Confirma el pago de la orden en el API demo y vuelve a preguntar su estado: si queda pagada, pasa a «Pago confirmado».
    func simularPagoDemo(api: ApiComprador) async {
        guard let creada = orden, puedeSimularPago else { return }
        errorPago = nil
        do {
            try await api.confirmarPagoDemo(publicId: creada.publicId, accessToken: creada.accessToken)
        } catch {
            if esCancelacion(error) { return }
            errorPago = mensajeDe(error)
            Haptica.error()
            return
        }
        mostrarBanco = false
        await verificar(api: api, intentos: CheckoutLogica.intentosVerificacion, silencioso: false)
    }
    #endif

    /// Consulta `GET orders/{id}/status` hasta `intentos` veces, cada 2 s, mientras siga pendiente.
    func verificar(api: ApiComprador, intentos: Int, silencioso: Bool) async {
        guard let creada = orden, !verificandoAhora else { return }
        verificandoAhora = true
        // Si no se confirma, se vuelve a la referencia o a la pregunta «¿Ya pagaste?», nunca al formulario.
        let previa: CheckoutFase = (fase == .referencia) ? .referencia : .pendiente
        fase = .verificando
        avisoPago = nil
        defer { verificandoAhora = false }

        var ultimo: CompraEstadoOrden = .desconocida
        var fallo: String?
        let vueltas = max(1, intentos)
        for vuelta in 0..<vueltas {
            if Task.isCancelled {
                fase = previa
                return
            }
            do {
                ultimo = try await estadoDeOrden(api: api, publicId: creada.publicId)
                fallo = nil
            } catch {
                if esCancelacion(error) {
                    fase = previa
                    return
                }
                ultimo = .desconocida
                fallo = mensajeDe(error)
            }
            if ultimo == .pagada || ultimo == .fallida { break }
            if vuelta < vueltas - 1 {
                try? await Task.sleep(nanoseconds: CheckoutLogica.pausaVerificacionSegundos * 1_000_000_000)
            }
        }

        switch ultimo {
        case .pagada:
            await confirmarPagada(api: api, publicId: creada.publicId)
        case .fallida:
            orden = nil
            urlBanco = nil
            llave.olvidar()
            fase = .editando
            errorPago = "El pago no se completó. Puedes intentarlo de nuevo."
            Haptica.error()
        case .pendiente, .desconocida:
            fase = previa
            if !silencioso {
                avisoPago = fallo ?? "Todavía no vemos tu pago. Si ya pagaste, puede tardar unos minutos."
            }
        }
    }

    private func estadoDeOrden(api: ApiComprador, publicId: String) async throws -> CompraEstadoOrden {
        let datos = try await api.api.get("orders/\(ApiComprador.segmento(publicId))/status", auth: false)
        let respuesta = try api.api.decodificar(RespuestaEstadoOrden.self, de: datos)
        return respuesta.estado
    }

    private func confirmarPagada(api: ApiComprador, publicId: String) async {
        // Con sesión, se guarda la copia de los boletos para verlos sin señal. Si falla no pasa nada:
        // la pestaña Boletos los vuelve a pedir.
        if api.api.tieneSesion {
            _ = try? await api.cargarOrden(publicId: publicId, accessToken: nil)
        }
        fase = .pagado
        Haptica.exito()
    }
}
