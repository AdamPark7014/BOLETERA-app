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

    // Código de descuento
    /// El cupón que el servidor ya validó (o `nil`). El total que se ve y el que se cobra son SIEMPRE los del servidor con este cupón.
    private(set) var codigoPromo: String?
    /// Se le dice a la persona cuando el cupón se quitó solo porque no descontaba nada.
    private(set) var avisoCodigo: String?
    /// Por qué el código escrito no sirve (el motivo del servidor) o por qué no se pudo revisar (sin señal).
    private(set) var motivoCodigo: String?
    private(set) var validandoCodigo = false

    // Reloj del apartado
    private(set) var segundos: Int?
    private(set) var vencidoPorServidor = false
    /// El vencimiento vigente del apartado: el que dice el servidor si ya contestó; si no, el de cuando se apartó.
    private(set) var venceEn: String?
    @ObservationIgnored private var vigia = VigiaDeRenovacion()
    /// Lo que se rellenó solo con la cuenta no cuenta como actividad de la persona.
    @ObservationIgnored private var camposSinTocar = ""

    // Cotización
    private(set) var cotizacion: CotizacionCarrito?
    private(set) var cotizacionClave: String?
    /// Con qué forma de pago y meses se cotizó (ver `CompraCotizacionCobro`): si cambian, el total anterior ya no vale.
    private(set) var cotizacionCobro: String?
    private(set) var cotizando = false
    private(set) var errorCotizacion: String?

    // Cobro
    private(set) var fase: CheckoutFase = .editando
    private(set) var procesando = false
    private(set) var orden: OrdenCreada?
    private(set) var errorPago: String?
    /// `ORDER_ACCESS_BUSY` que no cedió tras los reintentos: un intento anterior sigue en curso y pudo haber cobrado. Mientras esté, la
    /// barra de abajo no ofrece «Pagar» sino ir a la compra o revisar otra vez (misma llave); no se afirma que no se cobró.
    private(set) var compraEnProceso: CompraEnProceso?
    /// `HOLD_NOT_YOURS`: ese apartado no se puede cobrar. Mientras esté, la barra de abajo no ofrece «Pagar» sino elegir otra vez.
    private(set) var apartadoNoValido: ApartadoNoValido?
    private(set) var avisoPago: String?
    private(set) var urlBanco: URL?
    var mostrarBanco = false

    @ObservationIgnored private var llave = CompraLlaveIntento()
    /// Un cobro a la vez en esta pantalla de pago. Se suelta si falla; con la orden creada se queda puesto.
    @ObservationIgnored private var candado = CandadoDePago()
    /// El total que el servidor dio por bueno tras «El total cambió de $X a $Y»: solo vale para el intento (huella) que lo recibió. El
    /// siguiente «Pagar» lo manda como `expectedTotal` y así confirma el cambio.
    @ObservationIgnored private var totalConfirmado: (huella: String, total: Double)?
    /// El intento (huella) de la orden que se creó: si el banco la da por fallida, solo esa llave se suelta.
    @ObservationIgnored private var huellaDeLaOrden: String?
    @ObservationIgnored private var prellenado = false
    @ObservationIgnored private var generacionCotizacion = 0
    @ObservationIgnored private var yaCotizo = false
    @ObservationIgnored private var verificandoAhora = false
    /// Lo comparte la ficha: cuenta los «no es tuyo» aunque se elija otra vez y se abra otro pago.
    @ObservationIgnored private let rechazos: RechazosDeApartado

    init(apartado: CompraApartado, rechazos: RechazosDeApartado = RechazosDeApartado()) {
        self.rechazos = rechazos
        self.apartado = apartado
        self.metodos = CompraMetodos.disponibles(apartado.config.methods)
        self.metodo = CompraMetodos.inicial(apartado.config.methods)
        self.venceEn = apartado.expiresAt
        self.segundos = CompraReloj.segundosRestantes(expiraEn: apartado.expiresAt)
    }

    // MARK: Lo que se ve

    var opcionesTipo: [OpcionTipo] {
        TiposComprador.paraZona(evento: apartado.evento, oferta: apartado.oferta)
    }

    var avisoTipos: String? {
        TiposComprador.validar(cantidad: apartado.cantidad, tipos: apartado.evento.buyerTypes, seleccion: seleccion)
    }

    /// Identifica lo que se cotiza: los tipos elegidos y el cupón. Si cambia, hay que cotizar de nuevo y el total anterior no vale.
    var claveCotizacion: String { CuponPagoLogica.clave(seleccion: seleccion, codigo: codigoPromo) }

    /// La cotización, salvo mientras se vuelve a pedir: los totales de antes ya no valen.
    var cotizacionVigente: CotizacionCarrito? { cotizando ? nil : cotizacion }

    /// Hay un total del servidor y es de la elección que está en pantalla.
    var hayTotal: Bool {
        cotizacion != nil && cotizacionClave == claveCotizacion && cotizacionCobro == cobroCotizado && !cotizando
    }

    /// Meses que viajan con la cotización: solo con tarjeta, más de 1 y con un total que llegue al mínimo. Usa el último total del
    /// servidor (no `total`) para no depender de sí mismo.
    private var mesesParaCotizar: Int? {
        CompraMetodos.mensualidadesAEnviar(
            metodo: metodo, elegidas: mensualidades, total: cotizacion?.total, minimo: apartado.config.msiMinTotal
        )
    }

    /// Forma de pago y meses de lo que se va a cobrar ahora.
    var cobroCotizado: String { CompraCotizacionCobro.sufijo(metodo: metodo, mensualidades: mesesParaCotizar) }

    /// Cambia con lo que se cotiza (tipos, cupón, forma de pago, meses): la pantalla pregunta el total de nuevo.
    var idDeCotizacion: String { claveCotizacion + "#" + cobroCotizado }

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

    var puedePagar: Bool { fase == .editando && bloqueo == .ninguno && apartadoNoValido == nil }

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
        camposSinTocar = nombre + correo + celular
    }

    /// Con qué paga, en una frase: va junto al botón «Pagar».
    var resumenDePago: String {
        CheckoutLogica.resumenDePago(metodo: metodo, mensualidades: mensualidades)
    }

    // MARK: Reloj

    /// Cambia cuando el reloj tiene que arrancar otra vez: se descartó la orden o el servidor dijo otro vencimiento.
    var idDeReloj: String { (orden?.publicId ?? "") + "#" + (venceEn ?? "") }

    func notarActividad() {
        vigia.huboActividad()
    }

    /// Lo escrito en los datos: al cambiar, la persona sigue en el pago.
    var campos: String { nombre + correo + celular }

    func camposCambiaron() {
        if campos != camposSinTocar { notarActividad() }
    }

    /// Cada segundo con el pago a la vista: renueva el apartado solo si la persona sigue usándolo.
    func renovarSiSigueEnElPago(api: ApiComprador) async {
        guard orden == nil, !procesando, !vencidoPorServidor, !apartado.holdIds.isEmpty,
              let vence = Formato.fecha(venceEn) else { return }
        let holds: [String] = apartado.holdIds
        guard vigia.tocaPedir(holds, vence: vence) else { return }
        let sesion: String? = apartado.sesionInvitado
        let resultado: Renovacion = await Renovacion.pedir { try await api.renovarApartado(holds, sesion: sesion) }
        vigia.anotar(holds, resultado)
        let quedan: Int
        switch resultado {
        case .renovado(let segundos): quedan = max(0, segundos)
        case .vencido: quedan = 0
        case .noMas, .sinRespuesta: return
        }
        guard orden == nil else { return }
        venceEn = Formato.iso(Date().addingTimeInterval(Double(quedan)))
        segundos = CompraReloj.segundosRestantes(expiraEn: venceEn)
    }

    /// Pregunta al servidor cuánto le queda al apartado (al abrir el pago y al volver a la app). No lo alarga.
    func confirmarApartado(api: ApiComprador) async {
        guard orden == nil, !procesando, !vencidoPorServidor, !apartado.holdIds.isEmpty else { return }
        let holds: [String] = apartado.holdIds
        let sesion: String? = apartado.sesionInvitado
        let nuevo: String? = await CompraReloj.vencimientoDelServidor(actual: venceEn) {
            try await api.segundosDelApartado(holds, sesion: sesion)
        }
        guard orden == nil, !procesando, !vencidoPorServidor, nuevo != venceEn else { return }
        venceEn = nuevo
        segundos = CompraReloj.segundosRestantes(expiraEn: nuevo)
    }

    /// Actualiza los segundos que quedan cada segundo, hasta que venza o se cree la orden.
    func correrReloj() async {
        while !Task.isCancelled {
            segundos = CompraReloj.segundosRestantes(expiraEn: venceEn)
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

    // MARK: Código de descuento

    /// Deja puesto (o quita, con `nil`) el cupón que el servidor validó. Cambia la clave de la cotización: la pantalla vuelve a pedir
    /// el total con él y mientras llega no se puede pagar (el total que se vería no sería el del servidor).
    func aplicarCodigo(_ codigo: String?) {
        let nuevo: String? = CuponLogica.limpio(codigo)?.uppercased()
        guard nuevo != codigoPromo else { return }
        codigoPromo = nuevo
        avisoCodigo = nil
        motivoCodigo = nil
        errorCotizacion = nil
        errorPago = nil
    }

    func quitarCodigo() {
        motivoCodigo = nil
        aplicarCodigo(nil)
    }

    /// La persona volvió a escribir en el campo: el motivo del intento anterior ya no aplica.
    func editoElCodigo() {
        if motivoCodigo != nil { motivoCodigo = nil }
    }

    /// «Aplicar»: pregunta al servidor si el código sirve para este evento. Si sirve queda puesto y se cotiza con él; si no, se dice el
    /// motivo del servidor (vencido, agotado, no aplica) y el total no cambia. Sin señal se dice y se puede reintentar.
    func validarCodigo(_ escrito: String, api: ApiComprador) async {
        guard !validandoCodigo, !vencido, let codigo = CuponPagoLogica.paraValidar(escrito) else { return }
        validandoCodigo = true
        motivoCodigo = nil
        avisoCodigo = nil
        defer { validandoCodigo = false }
        do {
            switch try await api.validarCodigo(codigo, eventId: apartado.evento.id, correo: correo) {
            case .aplicado(let aplicado):
                aplicarCodigo(aplicado)
            case .noAplica(let motivo):
                motivoCodigo = motivo
            }
        } catch {
            if esCancelacion(error) { return }
            motivoCodigo = mensajeDe(error)
        }
    }

    // MARK: Cotizar

    /// Pide el total al servidor. Con cambios seguidos en los tipos espera 250 ms antes de preguntar y
    /// descarta respuestas viejas. Si la elección no vale (el servidor la rechazaría) no pregunta.
    func cotizar(api: ApiComprador) async {
        // Ya hay un total del servidor para esta misma elección (por ejemplo, tras quitarse solo un cupón que no descontaba).
        if hayTotal && errorCotizacion == nil { return }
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
        let codigo: String? = codigoPromo
        let seleccionAlPedir: [String: Int] = seleccion
        // Con qué se va a cobrar: la forma de pago y los meses viajan con la cotización (una regla de cobro puede cambiar el total).
        let metodoAlPedir: String = metodo
        let mesesAlPedir: Int? = mesesParaCotizar
        let cobroAlPedir: String = cobroCotizado
        if avisoTipos != nil {
            cotizacion = nil
            cotizacionClave = nil
            cotizacionCobro = nil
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
                seleccion: seleccion,
                promocion: codigo,
                metodo: metodoAlPedir,
                mensualidades: mesesAlPedir,
                holdIds: apartado.holdIds,
                sesion: apartado.sesionInvitado
            )
            if Task.isCancelled || mia != generacionCotizacion { return }
            cotizacion = resultado
            cotizacionClave = clave
            cotizacionCobro = cobroAlPedir
            cotizando = false
            // El servidor no rechaza un cupón malo al cotizar: solo no descuenta. Con descuento cero el cupón no se presume
            // «aplicado»: se quita, se avisa y el total que quedó es el normal.
            if codigo == codigoPromo, CuponLogica.sinEfecto(codigo: codigo, descuento: resultado.discount) {
                codigoPromo = nil
                avisoCodigo = CuponLogica.avisoSinDescuento
                cotizacionClave = CuponPagoLogica.clave(seleccion: seleccionAlPedir, codigo: nil)
            }
        } catch {
            if esCancelacion(error) || mia != generacionCotizacion { return }
            cotizacion = nil
            cotizacionClave = nil
            cotizacionCobro = nil
            errorCotizacion = mensajeDe(error)
            cotizando = false
        }
    }

    // MARK: Pagar

    /// Crea la orden. El candado y el estado `procesando` se ponen antes de cualquier espera: un segundo toque (o diez a la vez) no pasa.
    /// El candado se suelta si el cobro falla o se cancela; con la orden creada se queda puesto, porque la pantalla ya pasó al banco, a la
    /// referencia o a la confirmación y otro toque generaría otra orden con otra llave sobre los mismos lugares.
    @discardableResult
    func pagar(api: ApiComprador) async -> Bool {
        guard !procesando, puedePagar, candado.tomar() else { return false }
        procesando = true
        errorPago = nil
        avisoPago = nil
        compraEnProceso = nil
        var ordenCreada = false
        defer {
            procesando = false
            if !ordenCreada { candado.soltar() }
        }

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
            celular: celular,
            promocion: codigoPromo
        )
        let claveOrden = llave.llavePara(huella: huella)
        // Lo que la persona vio (o lo que ya confirmó tras un aviso de total cambiado): si el real es mayor, el servidor no cobra.
        let totalEsperado: Double? = (totalConfirmado?.huella == huella ? totalConfirmado?.total : nil) ?? total
        let celularLimpio = celular.trimmingCharacters(in: .whitespacesAndNewlines)
        do {
            // `ORDER_ACCESS_BUSY` (el API no pudo renovar la credencial en ese instante) se repite solo, con la misma llave.
            let creada = try await CompraOrden409.conReintentoSiOcupado { try await api.crearOrden(
                eventId: apartado.evento.id,
                holdIds: apartado.holdIds,
                offerId: apartado.oferta.id,
                nombre: nombre,
                correo: correo,
                celular: celularLimpio.isEmpty ? nil : celularLimpio,
                metodo: metodo,
                mensualidades: meses,
                tipos: tipos,
                promocion: codigoPromo,
                llaveIdempotencia: claveOrden,
                totalEsperado: totalEsperado,
                sesionDelApartado: apartado.sesionInvitado
            ) }
            rechazos.olvidar()
            orden = creada
            ordenCreada = true
            huellaDeLaOrden = huella
            await seguir(creada, api: api)
            return true
        } catch {
            if esCancelacion(error) { return false }
            if CompraOrden409.esApartadoNoValido(error) {
                // No se creó ni se cobró nada. La primera vez se ofrece elegir otra vez; la segunda se sueltan los lugares ya.
                llave.olvidar(huella: huella)
                let rechazo = ApartadoNoValido(repetido: rechazos.anotar())
                if rechazo.repetido {
                    await api.soltarApartados(apartado.holdIds, sesion: apartado.sesionInvitado)
                }
                apartadoNoValido = rechazo
                Haptica.error()
                return false
            }
            if let enProceso = CompraOrden409.compraEnProceso(error) {
                // Los lugares se quedan apartados, el apartado NO se da por vencido y no se afirma que no se cobró: el intento anterior
                // sigue en curso. Texto y botones fijos (iguales a la web); el siguiente «Revisar otra vez» usa la misma llave.
                compraEnProceso = enProceso
                Haptica.error()
                return false
            }
            if let cambio = CompraOrden409.totalCambiado(error) {
                // Nada se apartó ni se cobró: el intento terminó. Se dice lo que dijo el servidor («El total cambió de $500.00 a
                // $540.00. Confírmalo para continuar.»), se vuelve a cotizar y el siguiente «Pagar» confirma el total nuevo.
                llave.olvidar(huella: huella)
                totalConfirmado = (huella, cambio.nuevo)
                errorPago = mensajeDe(error)
                Haptica.error()
                cotizacionClave = nil
                await cotizar(api: api)
                return false
            }
            if let reanudada = CompraOrden409.ordenEnCurso(error) {
                // Los lugares están en una compra en curso que es de esta misma persona: se sigue con ella (referencia, banco o
                // confirmación), igual que si se acabara de crear.
                orden = reanudada
                ordenCreada = true
                huellaDeLaOrden = huella
                await seguir(reanudada, api: api)
                avisoPago = CompraTextos.compraRetomada
                return true
            }
            if CompraOrden409.esLugaresEnOtraOrden(error) {
                // Otra compra en curso tiene esos lugares y no es de esta persona: aquí no se puede pagar, hay que elegir otros.
                vencidoPorServidor = true
                errorPago = mensajeDe(error)
                Haptica.error()
                return false
            }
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
            // Esa orden ya no se puede repetir: se suelta su llave (las de otros intentos se quedan) y el candado.
            llave.olvidar(huella: huellaDeLaOrden)
            huellaDeLaOrden = nil
            candado.soltar()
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
        // La compra terminó: una compra idéntica después (aunque sea de la misma zona general) es otra orden con otra llave.
        llave.olvidar()
        huellaDeLaOrden = nil
        Haptica.exito()
    }
}
