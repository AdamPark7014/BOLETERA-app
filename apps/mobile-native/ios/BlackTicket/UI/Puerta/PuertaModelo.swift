import Foundation
import Observation
import SwiftUI
import UIKit

/// Estado compartido de la PUERTA: la función elegida y el modo (Entrada/Salida) valen para las tres
/// pestañas (Escanear, En vivo y Buscar). Vive arriba de ellas, así cambiar de pestaña no pierde nada.
///
/// El API decide si un boleto pasa; este modelo solo manda la lectura, espera la respuesta y la enseña. Un PASE
/// nunca sale sin respuesta del servidor, salvo sin señal: ahí se valida con la lista descargada en el teléfono
/// (`MotorSinRedPuerta`) y el escaneo queda en una cola que se manda en cuanto vuelve la señal.
@MainActor
@Observable
final class PuertaModelo {

    // MARK: Función y modo

    private(set) var configurado = false
    var funciones: EstadoCarga<[PuertaFuncion]> = .inicial
    /// Aviso (no bloqueante) cuando falla recargar las funciones y ya había una lista.
    var avisoFunciones: String?
    private(set) var eventoId: String?
    private(set) var modo: ModoPuerta = .entrada
    /// La hoja «¿Cambiar de función?» está abierta: la cámara se pausa.
    var confirmandoCambioFuncion = false
    /// La hoja de los últimos 20 escaneos está abierta: la cámara se pausa.
    var mostrandoHistorial = false

    // MARK: Escaneo

    /// Hay una lectura en el servidor. Mientras tanto el lector se pausa.
    var validando = false
    private(set) var veredicto: VeredictoPuerta?
    /// «Dejar pasar a mano», esperando la confirmación: mientras tanto no se lee otro boleto.
    private(set) var porDejarPasar: VeredictoPuerta?
    /// Los últimos 20 escaneos, el más nuevo primero.
    private(set) var historial = HistorialPuerta()
    /// Cifras de esta sesión para el Perfil.
    private(set) var resumen = ResumenSesionPuerta()

    // MARK: Puertas, código a mano y deshacer (Puerta v2)

    /// Las puertas de la función (`GET access/events/:id/gates`); vacío si no las hay o todavía no bajan.
    private(set) var puertas: [PuertaDeAcceso] = []
    /// La función tiene reglas por puerta: una puerta equivocada rebota con «PUERTA INCORRECTA».
    private(set) var reglasDePuerta = false
    /// Mi puerta (`zoneId`): se manda en cada escaneo. `nil` = ninguna elegida.
    private(set) var puertaElegidaId: String?
    /// La hoja «Elige tu puerta» está abierta: la cámara se pausa.
    var mostrandoPuertas = false
    /// La hoja «Código a mano» está abierta: la cámara se pausa.
    var mostrandoCodigo = false
    /// La última entrada que todavía se puede deshacer; `nil` si no hay o ya pasó su aviso.
    private(set) var entradaDeshacible: EntradaDeshacible?
    private(set) var deshaciendo = false
    /// Lo que pasó al deshacer («Entrada deshecha» o por qué no se pudo); se dice un momento.
    var avisoDeshacer: String?

    /// Mi puerta con su nombre; `nil` si no eligió o la lista no la trae.
    var puertaElegida: PuertaDeAcceso? {
        puertas.first(where: { (p: PuertaDeAcceso) -> Bool in p.id == puertaElegidaId })
    }

    /// Lo que dice el chip de «mi puerta»; `nil` = no hay nada que elegir.
    var textoDeMiPuerta: String? {
        ReglasPuertas.textoDelChip(puertas: puertas, elegida: puertaElegidaId, reglas: reglasDePuerta)
    }

    /// Hay reglas por puerta y todavía no eligió la suya.
    var pideElegirPuerta: Bool {
        ReglasPuertas.pideElegir(puertas: puertas, elegida: puertaElegidaId, reglas: reglasDePuerta)
    }

    func nombreDePuerta(_ id: String?) -> String? {
        ReglasPuertas.nombre(de: id, en: puertas)
    }

    // MARK: Sin señal

    /// La red del teléfono (la avisa `MonitorRedPuerta`). Sin red se valida en el teléfono si hay lista.
    private(set) var hayRed = true
    private(set) var lista: EstadoListaPuerta = .sinDescargar
    /// Escaneos hechos sin señal que todavía no llegan al servidor (la cola del disco).
    private(set) var pendientes = 0
    /// Pases de ESTE aparato que el servidor todavía no cuenta (PU6-02): la cola del disco, los enviados que la lectura de En
    /// vivo aún no trae y, en la versión de pruebas, los de demostración. Un solo número para el envío («Todo enviado» solo si es
    /// 0), para el «dentro» y para las tarjetas de En vivo.
    private(set) var sinConfirmar = ConteoDeCola.vacio
    private(set) var conflictos: [ConflictoSync] = []
    private(set) var sincronizando = false

    /// Lo que dice la banda de estado de arriba; `nil` = nada que decir.
    var banda: BandaSinRedPuerta? {
        BandaSinRedPuerta.para(
            hayRed: hayRed, lista: lista, sincronizando: sincronizando,
            pendientes: pendientes, conflictos: conflictos.count
        )
    }

    // MARK: En vivo

    var enVivo: EstadoCarga<PuertaEnVivo> = .inicial
    var avisoEnVivo: String?
    /// Aforo dentro: lo último del servidor, ajustado al instante con cada entrada o salida. Se guarda con las demás
    /// cifras: sin señal o al reabrir la app sigue diciendo lo último que se supo.
    var dentro: Int?

    // MARK: Buscar

    var consulta = ""
    var busqueda: EstadoCarga<[PuertaBoletoBuscado]>?
    var buscando = false
    var porAdmitir: PuertaBoletoBuscado?
    var admitiendo = false
    var errorAdmision: String?

    // MARK: Interno (no se observa)

    /// El id del boleto (del QR) y el código escrito de la lectura que está en el servidor: sirven para deshacer su entrada.
    @ObservationIgnored private var idDeLecturaEnCurso: String?
    @ObservationIgnored private var codigoDeLecturaEnCurso: String?
    /// El código escrito o impreso del veredicto que se ve: para volver a mandarlo ya confirmado.
    @ObservationIgnored private var codigoDelVeredicto: String?
    @ObservationIgnored private var puertaApi: PuertaApi?
    @ObservationIgnored private var local: PuertaLocal?
    @ObservationIgnored private var usuarioId = ""
    /// La función elegida con su nombre, guardada en el teléfono: sin señal (o mientras baja la lista de funciones) la
    /// puerta sigue diciendo cuál es en vez de «Función elegida».
    private var recordada: FuncionRecordada?
    @ObservationIgnored private var antirrebote = AntirrebotePuerta()
    @ObservationIgnored private var contadorVeredictos = 0
    @ObservationIgnored private var contadorBusquedas = 0
    /// Lo que hay en la cola de escaneos sin enviar, separado en entradas y salidas: el «dentro» del encabezado suma las
    /// unas y resta las otras (PU3-01). Solo se cambia con `fijarCola`.
    @ObservationIgnored private var colaPorModo = ConteoDeCola.vacio
    /// Sube con cada pase de este teléfono, cada cambio de la cola y cada vuelta de sincronía: una lectura del servidor
    /// que salió antes de eso y llega después ya no cuenta.
    @ObservationIgnored private var generacionDeConteo = 0
    /// La cola del disco ya se leyó: antes de eso no se sabe cuánto falta por enviar.
    @ObservationIgnored private var colaLeida = false
    /// Solo la versión de pruebas lo mueve (los pases de `demo:`, que nunca llegan al servidor); en tienda siempre es vacío.
    @ObservationIgnored private var demoLocal = ConteoDeCola.vacio
    /// Pases que el servidor SÍ confirmó (en línea) o cola que ya se envió, pero que la última lectura de En vivo aplicada aún no
    /// cuenta. Se vacía cuando llega una lectura pedida DESPUÉS de ellos (PU6-02).
    @ObservationIgnored private var enEspera = ConteoDeCola.vacio
    #if DEBUG
    /// Solo para `demo:sinred`: los códigos que ya «entraron» sin señal en esta sesión de demostración.
    @ObservationIgnored private var demoSinRedEscaneados: Set<String> = []
    #endif
    @ObservationIgnored private var motor: MotorSinRedPuerta?
    @ObservationIgnored private var trabajoDeLista: Task<Void, Never>?
    /// Espera la hora `expiresAt` de las claves y las borra aunque nadie toque la pantalla.
    @ObservationIgnored private var vigilante: Task<Void, Never>?
    /// Un cierre a la vez: dos cierres de la misma carpeta no mandan la cola dos veces.
    @ObservationIgnored private var candadoDeCierre: Task<Void, Never>?
    /// El cierre de sesión en curso (doble toque en «Cerrar sesión»).
    @ObservationIgnored private var cierreDeSesion: Task<Void, Never>?

    /// El aviso callado de la banda: la lista bajó sin claves de firma y esto dice por qué. `nil` = nada que decir.
    /// Solo si de verdad faltan claves por descargar: el día de la función el aviso no sale (PU3-09).
    var avisoClaves: String? {
        FranjaDeClaves.texto(
            motivo: lista.meta?.sinClavesMotivo,
            inicioMs: PuertaSinRed.milisDeIso(funcionActual?.inicio),
            ahoraMs: PuertaSinRed.ahoraMs()
        )
    }

    /// El chip de señal del encabezado («Sin señal · 3 por enviar»); `nil` = nada que decir. Un solo origen para el
    /// encabezado, la banda, En vivo y el Perfil.
    var chip: ChipSenal? {
        ReglasPuerta.chipDeSenal(
            hayRed: hayRed, pendientes: pendientes, sincronizando: sincronizando, hayLista: lista.tieneLista
        )
    }

    /// El estado único del envío (PU6-01) para Perfil, En vivo y la hoja de cerrar sesión: «Todo enviado» SOLO sin nada
    /// pendiente; con la cola vacía pero pases sin confirmar, «2 por confirmar».
    var envio: EstadoDeEnvio {
        EnvioPuerta.estado(
            hayRed: hayRed, enCola: pendientes, sinConfirmar: sinConfirmar.total, sincronizando: sincronizando
        )
    }

    /// El texto de `envio`.
    var estadoDeEnvio: String { envio.texto }

    // MARK: Arranque

    /// Se llama una vez al abrir la interfaz: fija la sesión, recuerda la función y el modo, y carga las funciones.
    func iniciar(api: ApiClient, usuarioId: String) async {
        configurar(api: api, usuarioId: usuarioId)
        await cargarFunciones()
        await cargarPuertas()
    }

    private func configurar(api: ApiClient, usuarioId: String) {
        guard !configurado else { return }
        self.puertaApi = PuertaApi(api: api)
        self.usuarioId = usuarioId
        let guardado = PuertaLocal(usuarioId: usuarioId)
        self.local = guardado
        self.eventoId = guardado.eventoElegido
        self.modo = guardado.modo
        self.recordada = guardado.funcionRecordada
        self.puertaElegidaId = guardado.eventoElegido.flatMap { (evento: String) -> String? in guardado.puertaElegida(evento: evento) }
        // Las cifras de la función se leen del teléfono: girar la pantalla, cambiar de perfil o cerrar la app no las pierde.
        if let evento = guardado.eventoElegido { cargarCifras(guardado.contadores(evento: evento)) }
        self.configurado = true
        // Claves vencidas de cualquier cuenta o función se van al abrir la puerta.
        let ahora = PuertaSinRed.ahoraMs()
        Task.detached(priority: .utility) { () -> Void in
            _ = BorradoPuerta.barrerVencidas(ahoraMs: ahora)
        }
        if let id = guardado.eventoElegido { prepararSinRed(id) }
    }

    // MARK: Funciones

    /// La función elegida: de la lista que bajó o, si no hay (sin señal), la que el teléfono recuerda.
    var funcionActual: PuertaFuncion? {
        guard let id = eventoId else { return nil }
        if let lista = funciones.valor, let f = lista.first(where: { (f: PuertaFuncion) -> Bool in f.id == id }) { return f }
        if let r = recordada, r.id == id { return r.comoFuncion }
        return nil
    }

    /// Guarda el nombre de la función elegida para poder enseñarlo sin señal.
    private func recordarFuncion() {
        guard let id = eventoId, let lista = funciones.valor,
              let f = lista.first(where: { (f: PuertaFuncion) -> Bool in f.id == id }) else { return }
        let nueva = FuncionRecordada(f)
        if nueva != recordada {
            recordada = nueva
            local?.guardarFuncionRecordada(nueva)
        }
    }

    private func cargarCifras(_ c: ContadoresPuerta) {
        resumen = ResumenSesionPuerta(c)
        dentro = c.dentro
    }

    /// Guarda las cifras de esta función: un solo lugar, el teléfono.
    private func guardarCifras() {
        guard let evento = eventoId else { return }
        local?.guardarContadores(
            ContadoresPuerta(
                escaneos: resumen.escaneos, entradas: resumen.entradas, salidas: resumen.salidas,
                rechazos: resumen.rechazos, dentro: dentro
            ),
            evento: evento
        )
    }

    func cargarFunciones() async {
        guard let puertaApi = puertaApi else { return }
        if funciones.valor == nil { funciones = .cargando }
        do {
            let lista = try await puertaApi.funciones()
            funciones = .listo(lista)
            avisoFunciones = nil
            // La función guardada pudo terminar o cambiar de organización: si ya no está, se vuelve a elegir.
            if let id = eventoId, !lista.contains(where: { (f: PuertaFuncion) -> Bool in f.id == id }) {
                elegirFuncion(nil)
            } else {
                recordarFuncion()
            }
            // Con una sola función no hay nada que elegir.
            if eventoId == nil, lista.count == 1, let unica = lista.first {
                elegirFuncion(unica.id)
            }
        } catch {
            if esCancelacion(error) { return }
            if funciones.valor == nil {
                funciones = .desde(error)
            } else {
                avisoFunciones = mensajeDe(error)
            }
        }
    }

    func elegirFuncion(_ id: String?) {
        let previa = eventoId
        // Lo que se estaba bajando o esperando de la función anterior se corta: no debe guardar nada después de cerrarla.
        let trabajoPrevio = trabajoDeLista
        vigilante?.cancel()
        vigilante = nil
        eventoId = id
        local?.guardarEvento(id)
        if id == nil {
            recordada = nil
            local?.guardarFuncionRecordada(nil)
        } else {
            recordarFuncion()
            if recordada?.id != id { recordada = nil }
        }
        enVivo = .inicial
        avisoEnVivo = nil
        // Cada función tiene sus cifras; las de la anterior se quedan guardadas con ella.
        if previa != id {
            cargarCifras(id.flatMap { (nuevo: String) -> ContadoresPuerta? in local?.contadores(evento: nuevo) } ?? .cero)
            historial = HistorialPuerta()
            // Las puertas y la entrada por deshacer son de cada función.
            puertas = []
            reglasDePuerta = false
            puertaElegidaId = id.flatMap { (nuevo: String) -> String? in local?.puertaElegida(evento: nuevo) }
            entradaDeshacible = nil
            avisoDeshacer = nil
            mostrandoPuertas = false
            mostrandoCodigo = false
        }
        busqueda = nil
        buscando = false
        consulta = ""
        porAdmitir = nil
        errorAdmision = nil
        veredicto = nil
        contadorBusquedas += 1
        antirrebote.olvidar()
        confirmandoCambioFuncion = false
        // Lo de la función anterior se suelta: la lista, la cola y los conflictos son de cada función.
        trabajoDeLista?.cancel()
        trabajoDeLista = nil
        motor = nil
        lista = .sinDescargar
        demoLocal = .vacio
        enEspera = .vacio
        fijarCola(.vacio, reiniciar: true)
        colaLeida = false
        conflictos = []
        sincronizando = false
        if let anterior = previa, anterior != id {
            // Cerrar la función: primero sube lo escaneado sin señal y DESPUÉS se borran su lista y sus claves.
            let motivo: MotivoBorrado = id == nil ? .cerrarFuncion : .otraFuncion
            Task {
                await trabajoPrevio?.value
                // Si la persona volvió a esa misma función antes de terminar de cerrarla, su lista nueva no se toca.
                if self.eventoId == anterior { return }
                await self.cerrarCarpetas([self.carpetaDeFuncion(anterior)], motivo: motivo)
            }
        }
        if let id = id {
            prepararSinRed(id)
            if previa != id { Task { await self.cargarPuertas() } }
        }
    }

    // MARK: Puertas

    /// Baja las puertas de la función. Sin señal o sin la ruta se sigue como antes: sin puertas, y el escaneo manda la puerta
    /// que ya estaba guardada (si la hay).
    func cargarPuertas() async {
        guard let puertaApi = puertaApi, let evento = eventoId else { return }
        var recibidas: PuertasDeFuncion?
        do {
            recibidas = try await puertaApi.puertas(eventId: evento)
        } catch {
            recibidas = nil
        }
        guard evento == eventoId else { return }
        if let datos = recibidas {
            puertas = datos.puertas
            reglasDePuerta = datos.reglas
            // La puerta guardada solo vale si todavía existe en la lista que bajó.
            let vigente = ReglasPuertas.vigente(puertaElegidaId, en: datos.puertas)
            if vigente != puertaElegidaId {
                puertaElegidaId = vigente
                local?.guardarPuertaElegida(vigente, evento: evento)
            }
        }
        #if DEBUG
        // Solo en la versión de pruebas: `-BT_DEMO_PUERTAS 1` pone tres puertas de demostración si el API no trae al menos dos.
        if puertas.count < 2 && UserDefaults.standard.bool(forKey: "BT_DEMO_PUERTAS") {
            puertas = PuertasDeDemostracion.lista
            reglasDePuerta = true
        }
        #endif
    }

    /// «Esta es mi puerta»: se guarda por función y se manda en cada escaneo. `nil` la quita.
    func elegirPuerta(_ id: String?) {
        guard let evento = eventoId else { return }
        puertaElegidaId = id
        local?.guardarPuertaElegida(id, evento: evento)
        antirrebote.olvidar()
        mostrandoPuertas = false
        Haptica.toque(.light)
    }

    /// «Sí, cambiar de función»: se confirmó y se vuelve a la lista de funciones.
    func confirmarCambioDeFuncion() {
        confirmandoCambioFuncion = false
        elegirFuncion(nil)
    }

    func cambiarModo(_ nuevo: ModoPuerta) {
        guard nuevo != modo else { return }
        modo = nuevo
        local?.guardarModo(nuevo)
        antirrebote.olvidar()
        Haptica.toque(.light)
    }

    // MARK: Escanear

    /// Lectura de la cámara. Devuelve `true` si ya se atendió (se mandó o era el mismo código de hace
    /// un momento) y `false` si todavía no se pudo (hay otra lectura en el servidor): el lector la vuelve a intentar.
    @discardableResult
    func leido(_ texto: String) -> Bool {
        guard configurado, let evento = eventoId, let puertaApi = puertaApi else { return false }
        let limpio = texto.trimmingCharacters(in: .whitespacesAndNewlines)
        if limpio.isEmpty { return true }
        // El QR del boleto en PDF o impreso trae solo el código (sin firma): viaja como `ticketCode`, igual que en Android.
        if CodigoManual.esCodigoImpreso(limpio) { return leidoPorCodigo(limpio) }
        if validando || porDejarPasar != nil { return false }
        let reloj = ProcessInfo.processInfo.systemUptime
        if !antirrebote.permite(limpio, ahora: reloj) { return true }

        validando = true
        idDeLecturaEnCurso = ReglasDeshacer.idDeQr(limpio)
        codigoDeLecturaEnCurso = nil
        let modoActual = modo
        let usuario = usuarioId
        let zona = puertaElegidaId
        Task {
            var resultado: ResultadoPuerta
            var enElTelefono: ValidacionLocal?
            if !self.hayRed, let l = self.validarEnElTelefono(limpio, modo: modoActual, evento: evento) {
                // Sin señal y con la lista en el teléfono: se valida ahí mismo, sin esperar a que se acabe el tiempo.
                enElTelefono = l
                resultado = l.resultado
            } else {
                resultado = await puertaApi.escanear(qr: limpio, eventId: evento, modo: modoActual, usuarioId: usuario, zonaId: zona)
                if case .aviso(let aviso) = resultado, aviso.tipo == .sinSenal,
                   let l = self.validarEnElTelefono(limpio, modo: modoActual, evento: evento) {
                    // La señal cayó a medio escaneo: se sigue con la lista del teléfono.
                    enElTelefono = l
                    resultado = l.resultado
                }
            }
            self.terminarEscaneo(resultado, evento: evento, enElTelefono: enElTelefono)
        }
        return true
    }

    /// Un código escrito a mano (o leído por un lector externo que no manda un QR). Va al servidor como `ticketCode`: sin
    /// firma, así que solo con señal. `true` si ya se atendió; `false` si hay otra lectura en el servidor.
    @discardableResult
    func leidoPorCodigo(_ texto: String) -> Bool {
        guard configurado, let evento = eventoId, let puertaApi = puertaApi else { return false }
        let codigo = CodigoManual.normalizar(texto)
        if codigo.isEmpty { return true }
        if CodigoManual.esQr(codigo) { return leido(codigo) }
        guard CodigoManual.esValido(codigo) else { return true }
        if validando || porDejarPasar != nil { return false }
        let reloj = ProcessInfo.processInfo.systemUptime
        if !antirrebote.permite("codigo:" + codigo, ahora: reloj) { return true }

        validando = true
        idDeLecturaEnCurso = nil
        codigoDeLecturaEnCurso = codigo
        let modoActual = modo
        let usuario = usuarioId
        let zona = puertaElegidaId
        let conSenal = hayRed
        Task {
            let resultado: ResultadoPuerta
            if conSenal {
                resultado = await puertaApi.escanearCodigo(
                    codigo: codigo, eventId: evento, modo: modoActual, usuarioId: usuario, zonaId: zona
                )
            } else {
                // Sin señal no hay con qué comprobar un código escrito (no lleva firma): se dice y no se marca nada.
                resultado = .aviso(AvisoPuerta(
                    titulo: "SIN SEÑAL",
                    detalle: "Un código escrito necesita señal. No se marcó nada. Escanea el QR para validar con la lista del teléfono.",
                    tipo: .sinSenal
                ))
            }
            self.terminarEscaneo(resultado, evento: evento, enElTelefono: nil)
        }
        return true
    }

    /// Lo que manda un lector externo (pistola o teclado Bluetooth/USB): un QR completo o un código corto.
    @discardableResult
    func leidoDeLectorExterno(_ texto: String) -> Bool {
        let limpio = texto.trimmingCharacters(in: .whitespacesAndNewlines)
        if limpio.isEmpty { return true }
        #if DEBUG
        if CodigoDemoPuerta.esDeDemostracion(limpio) { return leidoDeDemostracion(limpio) }
        #endif
        if CodigoManual.esQr(limpio) { return leido(limpio) }
        return leidoPorCodigo(limpio)
    }

    private func terminarEscaneo(_ resultado: ResultadoPuerta, evento: String, enElTelefono: ValidacionLocal?) {
        validando = false
        // Si falló la señal el boleto no se marcó: se puede volver a leer de inmediato.
        if case .aviso = resultado { antirrebote.olvidar() }
        // Si cambió de función mientras se validaba, el veredicto se enseña igual (el servidor ya lo marcó),
        // pero el aforo de la función nueva no se toca.
        mostrar(
            resultado,
            ajustaAforo: evento == eventoId,
            validadoEnTelefono: enElTelefono != nil,
            firmaVerificada: enElTelefono?.firmaVerificada ?? false,
            listaMs: enElTelefono != nil ? motor?.meta?.descargadoMs : nil,
            origen: enElTelefono != nil ? .telefono : .servidor
        )
    }

    /// Valida con la lista del teléfono y, si el boleto pasó, lo deja en la cola. `nil` si no hay lista de ESTA función.
    private func validarEnElTelefono(_ texto: String, modo: ModoPuerta, evento: String) -> ValidacionLocal? {
        guard evento == eventoId, let motor = motor, motor.eventId == evento else { return nil }
        // Si la hora de las claves ya pasó (el vigilante aún no despertó), la lista se suelta ahora y no se usa.
        if let guardada = motor.meta, guardada.clavesVencidas(ahoraMs: PuertaSinRed.ahoraMs()) {
            Task { await self.vencerClaves(motor) }
            return nil
        }
        guard let resultado = motor.validar(
            texto, modo: modo, ahoraMs: PuertaSinRed.ahoraMs(), puertaId: puertaElegidaId
        ) else { return nil }
        if let escaneo = resultado.escaneo { encolado(escaneo) }
        return resultado
    }

    /// Un pase hecho sin señal entró a la cola: cuenta como entrada o salida pendiente de enviar.
    private func encolado(_ escaneo: EscaneoLocal) {
        var conteo = colaPorModo
        if escaneo.modo == .salida {
            conteo.salidas += 1
        } else {
            conteo.entradas += 1
        }
        fijarCola(conteo)
    }

    /// Fija lo que hay en la cola (total y por modo) y avisa a las lecturas del servidor que van en camino que ya no
    /// están al día. Es el único lugar que cambia `pendientes`.
    /// Lo que salió de la cola (se envió) pasa a `enEspera`: el servidor ya lo tiene, pero la lectura de En vivo que se ve aún
    /// no (PU3-01 y PU6-02). `reiniciar` es para cambiar de función o cerrar sesión: ahí no se envió nada a la función nueva.
    private func fijarCola(_ conteo: ConteoDeCola, reiniciar: Bool = false) {
        if conteo != colaPorModo { generacionDeConteo += 1 }
        if !reiniciar {
            enEspera = enEspera.mas(ConteoDeCola.quePartio(antes: colaPorModo, despues: conteo))
        }
        colaPorModo = conteo
        pendientes = conteo.total
        recalcularSinConfirmar()
    }

    /// `sinConfirmar` = cola + enviado sin reflejar + demostración. Con una lectura de En vivo a la vista, el «dentro» sale de
    /// la misma base que las tarjetas (`EnVivoPuerta.dentro`): el encabezado, «Adentro ahora» y la suma por puerta cuadran.
    private func recalcularSinConfirmar() {
        sinConfirmar = colaPorModo.mas(enEspera).mas(demoLocal)
        if let datos = enVivo.valor {
            dentro = EnVivoPuerta.dentro(entraron: datos.entraron, salieron: datos.salieron, sinConfirmar: sinConfirmar)
        }
    }

    /// Enseña el veredicto, ajusta el aforo y las cifras, lo anota en el historial y suena y vibra distinto.
    private func mostrar(
        _ resultado: ResultadoPuerta,
        ajustaAforo: Bool = true,
        validadoEnTelefono: Bool = false,
        firmaVerificada: Bool = false,
        listaMs: Int64? = nil,
        origen: OrigenDePase = .servidor,
        aMano: Bool = false
    ) {
        if ajustaAforo, case .pase(let accion, _) = resultado { registrarPase(accion, origen: origen) }
        // Un veredicto que llega de una función que ya se cerró no suma a las cifras de la función nueva.
        if ajustaAforo { resumen.contar(resultado) }
        contadorVeredictos += 1
        let idDelBoleto = idDeLecturaEnCurso
        idDeLecturaEnCurso = nil
        codigoDelVeredicto = codigoDeLecturaEnCurso
        codigoDeLecturaEnCurso = nil
        let nuevo = VeredictoPuerta(
            id: contadorVeredictos,
            resultado: resultado,
            validadoEnTelefono: validadoEnTelefono,
            firmaVerificada: firmaVerificada,
            listaMs: listaMs,
            modo: modo,
            aMano: aMano
        )
        veredicto = nuevo
        historial.agregar(RegistroEscaneoPuerta(
            id: nuevo.id,
            ms: PuertaSinRed.ahoraMs(),
            resultado: resultado,
            sinRed: nuevo.sinRed,
            firmaVerificada: firmaVerificada,
            listaMs: listaMs,
            modo: modo,
            boletoId: boletoDelPase(resultado, idDelQr: idDelBoleto),
            esDemo: origen == .demo
        ))
        if ajustaAforo { registrarEntradaDeshacible(nuevo, idDelQr: idDelBoleto, origen: origen) }
        if ajustaAforo, origen == .servidor, case .pase(let accion, _) = resultado,
           let id = boletoDelPase(resultado, idDelQr: idDelBoleto) {
            motor?.anotarEnLinea(
                ticketId: id, accion: accion, ahoraMs: PuertaSinRed.ahoraMs(), puertaId: puertaElegidaId
            )
        }
        if ajustaAforo { guardarCifras() }
        retroalimentar(nuevo)
        UIAccessibility.post(notification: .announcement, argument: nuevo.textoParaVoz)
    }

    func descartar(_ id: Int) {
        if veredicto?.id == id { veredicto = nil }
    }

    // MARK: Dejar pasar a mano

    func pedirDejarPasar(_ id: Int) {
        guard let actual = veredicto, actual.id == id,
              case .rechazo(let rechazo) = actual.resultado, rechazo.decidir != nil else { return }
        porDejarPasar = actual
    }

    func cancelarDejarPasar() { porDejarPasar = nil }

    /// Recibe el veredicto que se confirmó (el de la alerta), no el que esté en pantalla en ese momento.
    func confirmarDejarPasar(_ confirmado: VeredictoPuerta) {
        porDejarPasar = nil
        guard case .rechazo(let rechazo) = confirmado.resultado, let decision = rechazo.decidir,
              let evento = eventoId, !validando else { return }
        switch decision {
        case .sinRed(let ticketId, let firma):
            guard let motor = motor, motor.eventId == evento,
                  let local = motor.dejarPasar(
                      ticketId: ticketId, firma: firma, ahoraMs: PuertaSinRed.ahoraMs(), puertaId: puertaElegidaId
                  ) else { return }
            if let escaneo = local.escaneo { encolado(escaneo) }
            idDeLecturaEnCurso = ticketId
            mostrar(
                local.resultado, validadoEnTelefono: true, listaMs: motor.meta?.descargadoMs, origen: .telefono, aMano: true
            )
        case .enLinea:
            guard let codigo = codigoDelVeredicto, let puertaApi = puertaApi else { return }
            validando = true
            codigoDeLecturaEnCurso = codigo
            let modoActual = modo
            let usuario = usuarioId
            let zona = puertaElegidaId
            Task {
                let resultado = await puertaApi.escanearCodigo(
                    codigo: codigo, eventId: evento, modo: modoActual, usuarioId: usuario, zonaId: zona,
                    confirmarSinComprobar: true
                )
                self.terminarEscaneo(resultado, evento: evento, enElTelefono: nil)
            }
        }
    }

    // MARK: Deshacer una entrada (P4)

    /// El id del boleto de un pase: el que mandó el API, o el del QR que se leyó.
    private func boletoDelPase(_ resultado: ResultadoPuerta, idDelQr: String?) -> String? {
        guard case .pase(_, let boleto) = resultado else { return nil }
        return boleto.idBoleto ?? idDelQr
    }

    /// Tras una entrada confirmada por el servidor queda a la vista «Entrada marcada · Deshacer». Una salida, un rechazo y lo
    /// validado sin señal (que aún no llegó al servidor) no se pueden deshacer.
    private func registrarEntradaDeshacible(_ veredicto: VeredictoPuerta, idDelQr: String?, origen: OrigenDePase) {
        guard case .pase(let accion, let boleto) = veredicto.resultado else { return }
        guard ReglasDeshacer.esDeshacible(accion), !veredicto.sinRed else {
            entradaDeshacible = nil
            return
        }
        avisoDeshacer = nil
        entradaDeshacible = EntradaDeshacible(
            id: veredicto.id,
            codigo: boleto.codigo,
            boletoId: boleto.idBoleto ?? idDelQr,
            nombre: boleto.titular,
            accion: accion,
            ms: PuertaSinRed.ahoraMs(),
            esDemo: origen == .demo
        )
    }

    /// Se acabó el tiempo del aviso (o se cerró): ya no se ofrece desde la pantalla, aunque el historial la sigue ofreciendo
    /// mientras el API lo permita (10 min).
    func soltarDeshacer(_ id: Int) {
        if entradaDeshacible?.id == id { entradaDeshacible = nil }
    }

    func limpiarAvisoDeshacer() {
        avisoDeshacer = nil
    }

    /// Deshace una entrada desde la fila del historial (mientras el API lo permita, 10 min).
    func deshacerDeHistorial(_ registro: RegistroEscaneoPuerta) async {
        guard case .pase(let accion, let boleto) = registro.resultado else { return }
        let entrada = EntradaDeshacible(
            id: registro.id,
            codigo: boleto.codigo,
            boletoId: registro.boletoId,
            nombre: boleto.titular,
            accion: accion,
            ms: registro.ms,
            esDemo: registro.esDemo
        )
        await deshacer(entrada)
    }

    /// Deshace la entrada que se ve en el aviso.
    func deshacerUltimaEntrada() async {
        guard let entrada = entradaDeshacible else { return }
        await deshacer(entrada)
    }

    /// Deshace una entrada de este teléfono (del aviso o del historial): `POST access/events/:id/undo-entry`. Si no se conoce
    /// el id del boleto (se escribió el código), se busca por su código. Al terminar el aforo baja y las cifras se corrigen.
    func deshacer(_ entrada: EntradaDeshacible) async {
        guard !deshaciendo, let evento = eventoId else { return }
        guard ReglasDeshacer.puede(accion: entrada.accion, marcadaMs: entrada.ms, ahoraMs: PuertaSinRed.ahoraMs()) else {
            avisoDeshacer = "Ya pasaron los 10 minutos para deshacer. Pide a un supervisor que lo revise."
            soltarDeshacer(entrada.id)
            return
        }
        deshaciendo = true
        defer { deshaciendo = false }
        if entrada.esDemo {
            aplicarDeshecho(entrada)
            return
        }
        guard let puertaApi = puertaApi else { return }
        do {
            var boletoId: String? = entrada.boletoId
            if boletoId == nil { boletoId = try await buscarIdPorCodigo(entrada.codigo, evento: evento, puertaApi: puertaApi) }
            guard let listo = boletoId else {
                avisoDeshacer = "No se encontró el boleto para deshacer su entrada."
                return
            }
            _ = try await puertaApi.deshacerEntrada(eventId: evento, ticketId: listo)
            guard evento == eventoId else { return }
            motor?.olvidarEntrada(ticketId: listo)
            aplicarDeshecho(entrada)
            await refrescarEnVivo()
        } catch {
            if esCancelacion(error) { return }
            let api = error as? ApiError
            avisoDeshacer = ReglasDeshacer.textoDeFallo(codigo: api?.codigo ?? 0, mensaje: api?.mensaje ?? "")
        }
    }

    /// El id de un boleto por su código, con la búsqueda de la puerta.
    private func buscarIdPorCodigo(_ codigo: String, evento: String, puertaApi: PuertaApi) async throws -> String? {
        let lista = try await puertaApi.buscar(eventId: evento, consulta: codigo)
        let igual = lista.first(where: { (b: PuertaBoletoBuscado) -> Bool in b.codigo.uppercased() == codigo.uppercased() })
        if let encontrado = igual { return encontrado.id }
        return lista.count == 1 ? lista.first?.id : nil
    }

    /// La entrada ya se deshizo en el servidor: baja el aforo, se corrigen las cifras y la fila del historial queda marcada.
    private func aplicarDeshecho(_ entrada: EntradaDeshacible) {
        generacionDeConteo += 1
        resumen.escaneos = max(0, resumen.escaneos - 1)
        resumen.entradas = max(0, resumen.entradas - 1)
        historial.marcarDeshecha(id: entrada.id)
        // Si el pase todavía estaba «en espera» (el servidor lo confirmó pero En vivo aún no lo cuenta), basta quitarlo de ahí;
        // si ya estaba contado, el número baja uno (y la siguiente lectura del servidor lo confirma).
        var reflejado = true
        if entrada.esDemo {
            demoLocal = ConteoDeCola(entradas: max(0, demoLocal.entradas - 1), salidas: demoLocal.salidas)
            reflejado = false
        } else if enEspera.entradas > 0 {
            enEspera = ConteoDeCola(entradas: enEspera.entradas - 1, salidas: enEspera.salidas)
            reflejado = false
        }
        if reflejado || enVivo.valor == nil {
            dentro = dentro.map { (n: Int) -> Int in max(0, n - 1) }
        }
        if !reflejado { recalcularSinConfirmar() }
        if veredicto?.id == entrada.id { veredicto = nil }
        entradaDeshacible = nil
        guardarCifras()
        avisoDeshacer = "Entrada deshecha"
        Haptica.toque(.medium)
        UIAccessibility.post(notification: .announcement, argument: "Entrada deshecha")
    }

    /// De dónde viene un pase: lo confirmó el servidor, se validó en el teléfono (ya está en la cola) o es de demostración.
    private enum OrigenDePase {
        case servidor
        case telefono
        case demo
    }

    /// Un pase de este aparato mueve las cifras al instante (PU6-02). Uno confirmado por el servidor queda «en espera» hasta
    /// que una lectura pedida después lo cuente; uno de la cola ya está en `colaPorModo` (`encolado`); uno de demostración nunca
    /// llega al servidor. Con una lectura de En vivo a la vista, el «dentro» se vuelve a calcular de la misma base que las
    /// tarjetas; sin ella, el número se mueve ±1.
    private func registrarPase(_ accion: AccionPuerta, origen: OrigenDePase) {
        generacionDeConteo += 1
        switch origen {
        case .servidor:
            enEspera = enEspera.conPase(accion)
        case .telefono:
            break
        case .demo:
            demoLocal = demoLocal.conPase(accion)
        }
        if enVivo.valor == nil {
            dentro = ContadorDentro.tras(pase: accion, actual: dentro)
        }
        recalcularSinConfirmar()
    }

    /// Un sonido y una vibración distintos por veredicto: se reconocen sin mirar la pantalla. Pase: tono agudo y vibración de
    /// éxito. Aviso (y «pide ID»): tono medio doble y vibración de advertencia. Rechazo: tono grave y áspero, vibración de error
    /// y tres golpes fuertes; ese tono NUNCA suena en un pase. Respetan los interruptores del equipo.
    private func retroalimentar(_ veredicto: VeredictoPuerta) {
        let aspecto = ConstructorDeAspecto.de(veredicto, puertas: puertas)
        switch aspecto.sonido {
        case .pase: Retroalimentacion.sonar(.pase)
        case .aviso: Retroalimentacion.sonar(.aviso)
        case .rechazo: Retroalimentacion.sonar(.rechazo)
        }
        guard AjustesEquipo.compartidos.vibracion else { return }
        switch aspecto.haptico {
        case .pase:
            Haptica.exito()
        case .aviso:
            Haptica.aviso()
        case .rechazo:
            Haptica.error()
            Haptica.golpes(3, estilo: .heavy, cada: 140)
        }
    }

    #if DEBUG
    /// SOLO EN LA VERSIÓN DE PRUEBAS: cada código `demo:xxx` enseña un veredicto sin cámara (la tabla vive en
    /// `CodigoDemoPuerta`). Un texto que lleve «demo:» NUNCA se manda al servidor como si fuera un QR: si no es un código
    /// conocido se ignora (antes los códigos se concatenaban y el servidor contestaba «NO ES UN BOLETO», PU6-04).
    /// En una versión de tienda este método no existe.
    @discardableResult
    func leidoDeDemostracion(_ texto: String) -> Bool {
        guard CodigoDemoPuerta.esDeDemostracion(texto) else { return false }
        // Dos veredictos de demostración que no están en `CodigoDemoPuerta` (es de Data): la puerta equivocada y un pase con nota para
        // la puerta (la franja «REVISA»). Solo en la versión de pruebas; nada llega al servidor.
        let ultimo: String = texto.lowercased().components(separatedBy: "demo:").last ?? ""
        let nombreDemo: String = String(ultimo.prefix(while: { (c: Character) -> Bool in c.isLetter || c.isNumber }))
        if nombreDemo == "puerta" {
            mostrar(
                .rechazo(RechazoPuerta(
                    titulo: "PUERTA INCORRECTA",
                    detalle: "Pasa por Puerta Sur",
                    consejo: "No se marcó como usado.",
                    codigoBoleto: "BT-4F8K2Q"
                )),
                validadoEnTelefono: false, listaMs: nil, origen: .demo
            )
            return true
        }
        if nombreDemo == "revisa" {
            var boleto: PuertaBoleto = boletoDeDemostracion()
            boleto = PuertaBoleto(
                codigo: boleto.codigo, seccion: boleto.seccion, fila: boleto.fila, asiento: boleto.asiento,
                funcion: boleto.funcion, titular: boleto.titular, tipo: boleto.tipo,
                tipoComprador: boleto.tipoComprador, nota: "Credencial INAPAM vigente"
            )
            mostrar(.pase(.entrada, boleto), validadoEnTelefono: false, listaMs: nil, origen: .demo)
            return true
        }
        guard let codigo = CodigoDemoPuerta.interpretar(texto) else { return true }
        let resultado: ResultadoPuerta
        var enTelefono = false
        var listaMs: Int64?
        let accionDelModo: AccionPuerta = modo == .salida ? .salida : .entrada
        switch codigo {
        case .pase:
            // El pase de demostración sigue el modo elegido: en Salida enseña el veredicto de salida (capturas de PU3-05).
            resultado = .pase(accionDelModo, boletoDeDemostracion())
        case .entrada:
            resultado = .pase(.entrada, boletoDeDemostracion())
        case .salida:
            resultado = .pase(.salida, boletoDeDemostracion())
        case .yaEntro:
            var yaEntro = RechazoPuerta(
                titulo: "YA ENTRÓ",
                // La hora de verdad (hace 4 min), no una fija: el demo nunca cuenta una hora que aún no pasó (PU-22).
                detalle: InterpretePuerta.detalleYaEscaneado(
                    primera: Date().addingTimeInterval(-240), ahora: Date(), por: nil, usuarioId: nil
                ),
                consejo: "Posible reventa o copia. Habla con la persona o llama a supervisión.",
                codigoBoleto: "BT-7K2M9",
                yaEntro: true
            )
            yaEntro.primeraMs = PuertaSinRed.ahoraMs() - 240_000
            // La primera puerta de la lista (la del API o las de demostración): así el veredicto siempre dice por cuál entró.
            yaEntro.primeraPuertaId = puertas.first?.id ?? PuertasDeDemostracion.norte.id
            resultado = .rechazo(yaEntro)
        case .rechazo:
            resultado = .rechazo(RechazoPuerta(
                titulo: "BOLETO NO VÁLIDO",
                detalle: "El boleto está cancelado, reembolsado o ya se transfirió.",
                consejo: "Que el portador revise su boleto actual en su app.",
                codigoBoleto: "BT-7K2M9"
            ))
        case .noEsBoleto:
            resultado = .rechazo(RechazoPuerta(
                titulo: "NO ES UN BOLETO",
                detalle: "Ese código no es un boleto de Black Ticket."
            ))
        case .repite:
            resultado = .aviso(AvisoPuerta(
                titulo: "SIN SEÑAL",
                detalle: "No se pudo validar el boleto. No se marcó. Vuelve a escanear.",
                tipo: .sinSenal
            ))
        case .vencida:
            resultado = .aviso(AvisoPuerta(
                titulo: "SESIÓN VENCIDA",
                detalle: "Tu sesión venció. Vuelve a entrar. El boleto no se marcó.",
                tipo: .sesionVencida
            ))
        case .sinPermiso:
            resultado = .aviso(AvisoPuerta(
                titulo: "SIN PERMISO",
                detalle: "Tu cuenta no tiene permiso para escanear en esta función. El boleto no se marcó.",
                tipo: .sinPermiso
            ))
        case .sinConfirmar:
            // Un pase validado en el teléfono sin poder comprobar el código: sigue el modo elegido y no guarda memoria.
            enTelefono = true
            listaMs = PuertaSinRed.ahoraMs() - 12 * 60_000
            resultado = .pase(accionDelModo, PuertaBoleto(codigo: ReglasPuerta.codigoLegible("cm4x9k2p7")))
        case .sinRed:
            // El mismo boleto dos veces sin señal: la segunda dice que ya entró, igual que el teléfono de verdad.
            let codigoLegible = ReglasPuerta.codigoLegible("cm4x9k2p7")
            enTelefono = true
            listaMs = PuertaSinRed.ahoraMs() - 12 * 60_000
            if demoSinRedEscaneados.contains(codigoLegible) {
                resultado = .rechazo(RechazoPuerta(
                    titulo: "YA ENTRÓ",
                    detalle: "Este boleto ya entró, en este teléfono.",
                    consejo: "Posible reventa o copia. Habla con la persona o llama a supervisión.",
                    codigoBoleto: codigoLegible,
                    yaEntro: true,
                    sinRed: true
                ))
            } else {
                demoSinRedEscaneados.insert(codigoLegible)
                resultado = .pase(.entrada, PuertaBoleto(codigo: codigoLegible))
            }
        }
        // Un pase de demostración nunca llega al servidor: se recuerda aparte (`demoLocal`) para que el «dentro» de las capturas
        // no vuelva atrás con la primera lectura (PU3-01) y para que el envío lo diga («2 por confirmar», PU6-01).
        mostrar(resultado, validadoEnTelefono: enTelefono, listaMs: listaMs, origen: .demo)
        return true
    }

    private func boletoDeDemostracion() -> PuertaBoleto {
        PuertaBoleto(
            codigo: "BT-7K2M9", seccion: "Cielo 301", fila: "C", asiento: "14",
            funcion: "Final Regional", titular: "Ana López Pérez", tipo: "General",
            tipoComprador: nil, nota: nil
        )
    }
    #endif

    // MARK: En vivo

    func refrescarEnVivo() async {
        guard let puertaApi = puertaApi, let evento = eventoId else { return }
        if enVivo.valor == nil { enVivo = .cargando }
        let alPedir = MomentoDeLectura(generacion: generacionDeConteo, sincronizando: sincronizando)
        do {
            let datos = try await puertaApi.enVivo(eventId: evento)
            guard evento == eventoId else { return }
            avisoEnVivo = nil
            // PU3-01: una lectura que salió antes de un pase, de un cambio de la cola o de un envío ya no refleja a este
            // aparato (ver `ContadorDentro`).
            let alLlegar = MomentoDeLectura(generacion: generacionDeConteo, sincronizando: sincronizando)
            let desfasada = ContadorDentro.esDesfasada(alPedir: alPedir, alLlegar: alLlegar, colaLeida: colaLeida)
            if desfasada, enVivo.valor != nil {
                // PU6-02: una lectura vieja no reemplaza a la que se ve: las tarjetas y el «dentro» siguen de la misma base
                // (la lectura buena llega en la siguiente vuelta, 7 s en En vivo o 15 s en Escanear).
                return
            }
            enVivo = .listo(datos)
            if !desfasada {
                // Esta lectura se pidió DESPUÉS de todo lo de este aparato: ya lo cuenta el servidor.
                enEspera = .vacio
            }
            // PU-07: una sola fuente. «Dentro» = entraron − salieron del mismo payload que pinta En vivo (más lo de este aparato
            // que el servidor aún no cuenta), no el `insideNow` aparte del servidor.
            sinConfirmar = colaPorModo.mas(enEspera).mas(demoLocal)
            dentro = EnVivoPuerta.dentro(entraron: datos.entraron, salieron: datos.salieron, sinConfirmar: sinConfirmar)
            guardarCifras()
        } catch {
            if esCancelacion(error) { return }
            guard evento == eventoId else { return }
            if enVivo.valor == nil {
                enVivo = .desde(error)
            } else {
                avisoEnVivo = mensajeDe(error)
            }
        }
    }

    // MARK: Sin señal

    /// Carga lo que ya hay en el teléfono para esa función y, con señal, manda la cola y trae la lista al día.
    private func prepararSinRed(_ evento: String) {
        trabajoDeLista?.cancel()
        let carpeta = AlmacenSinRed.carpetaDe(usuarioId: usuarioId, eventId: evento)
        let nuevo = MotorSinRedPuerta(eventId: evento, almacen: AlmacenSinRed(carpeta: carpeta))
        motor = nuevo
        trabajoDeLista = Task {
            let disco = await nuevo.cargarDeDisco()
            guard self.motor === nuevo else { return }
            if let m = disco.meta { self.lista = .lista(m) }
            self.fijarCola(disco.conteo)
            self.colaLeida = true
            self.conflictos = disco.conflictos
            self.vigilarVencimiento(nuevo)
            if self.hayRed { await self.sincronizarCola(nuevo) }
            // Las funciones que se quedaron abiertas (la app se cerró a medias) suben su cola y sueltan sus claves.
            await self.cerrarFuncionesViejas(actual: evento)
            if self.hayRed { await self.actualizarLista(nuevo, forzar: false) }
        }
    }

    /// El monitor de red avisa cuando la señal sube o baja. Al volver la señal se manda la cola y se refresca la lista.
    func cambioDeRed(_ hay: Bool) {
        let antes = hayRed
        hayRed = hay
        // Si la app abrió sin señal, las funciones no llegaron: se piden de nuevo al volver la red.
        if hay, !antes, funciones.valor == nil {
            Task { await self.cargarFunciones() }
        }
        guard hay, !antes, let actual = motor else { return }
        trabajoDeLista?.cancel()
        trabajoDeLista = Task {
            await self.sincronizarCola(actual)
            await self.cerrarFuncionesViejas(actual: actual.eventId)
            await self.actualizarLista(actual, forzar: false)
        }
    }

    /// Botón «Sincronizar» de la banda: manda la cola y baja la lista de nuevo.
    func actualizarListaAhora() {
        guard hayRed, let actual = motor else { return }
        trabajoDeLista?.cancel()
        trabajoDeLista = Task {
            await self.sincronizarCola(actual)
            await self.actualizarLista(actual, forzar: true)
        }
    }

    /// Si quedaron escaneos hechos con la señal rota (la red decía que sí, el servidor no contestaba), se vuelven a
    /// intentar solos mientras la pantalla de escanear se ve.
    func sincronizarSiHaceFalta() async {
        guard hayRed, pendientes > 0, !sincronizando, let actual = motor else { return }
        await sincronizarCola(actual)
    }

    func descartarConflictos() {
        conflictos = []
        motor?.descartarConflictos()
    }

    /// Descarga la lista de la función (varias páginas) y la guarda. La que ya está se conserva si falla.
    private func actualizarLista(_ delMotor: MotorSinRedPuerta, forzar: Bool) async {
        guard let puertaApi = puertaApi, motor === delMotor else { return }
        let evento = delMotor.eventId
        let actual = delMotor.meta
        // Una lista de menos de 20 minutos no se vuelve a bajar al cambiar de pestaña o de señal.
        if !forzar, let m = actual, PuertaSinRed.ahoraMs() - m.descargadoMs < PuertaSinRed.vigenciaListaMs { return }
        // Lo escaneado sin señal debe haber llegado al servidor antes de reemplazar la lista.
        if pendientes > 0 { return }
        lista = .descargando(cargados: 0)
        let inicioDescarga = PuertaSinRed.ahoraMs()
        do {
            var todas: [EntradaManifiesto] = []
            var clavesDePaginas: [ClavesManifiesto?] = []
            var cursor: String?
            var emitido: String?
            var completa = false
            for _ in 0..<60 {
                let pagina = try await puertaApi.paginaDeLista(eventId: evento, cursor: cursor)
                try Task.checkCancellation()
                // La persona cambió de función mientras bajaba: nada de lo que llegó se guarda.
                if motor !== delMotor || eventoId != evento { return }
                todas.append(contentsOf: pagina.entradas)
                clavesDePaginas.append(pagina.claves)
                emitido = pagina.emitido ?? emitido
                lista = .descargando(cargados: todas.count)
                cursor = pagina.siguiente
                if cursor == nil {
                    completa = true
                    break
                }
            }
            // Las claves solo se guardan si TODAS las páginas las trajeron y hay una hora futura para borrarlas.
            let ahora = PuertaSinRed.ahoraMs()
            let decision = PuertaSinRed.decidirClaves(clavesDePaginas, ahoraMs: ahora)
            let entradas: [EntradaManifiesto]
            if decision.guardar {
                entradas = todas
            } else {
                entradas = todas.map { (e: EntradaManifiesto) -> EntradaManifiesto in e.sinClave() }
            }
            let meta = MetaManifiesto(
                eventId: evento, emitido: emitido, descargadoMs: ahora,
                total: todas.count, completo: completa,
                clavesVencenMs: decision.guardar ? decision.vencenMs : nil,
                sinClavesMotivo: decision.guardar ? nil : decision.motivo
            )
            if motor !== delMotor || eventoId != evento { return }
            try await delMotor.instalarLista(entradas, meta: meta, inicioDescargaMs: inicioDescarga)
            if motor === delMotor {
                lista = .lista(meta)
                vigilarVencimiento(delMotor)
            }
        } catch {
            guard motor === delMotor else { return }
            if Task.isCancelled || esCancelacion(error) {
                // Otra vuelta tomó el relevo: se deja lo que había.
                lista = actual.map { (m: MetaManifiesto) -> EstadoListaPuerta in .lista(m) } ?? .sinDescargar
                return
            }
            if let m = actual, delMotor.tieneLista {
                lista = .lista(m)
            } else {
                lista = .falla(mensaje: mensajeDe(error), meta: actual)
            }
        }
    }

    /// Manda al servidor lo escaneado sin señal. Si falla, la cola queda como estaba.
    private func sincronizarCola(_ delMotor: MotorSinRedPuerta) async {
        guard let puertaApi = puertaApi, motor === delMotor, !sincronizando else { return }
        if delMotor.pendientes() == 0 {
            fijarCola(.vacio)
            return
        }
        sincronizando = true
        let resumenSync = await delMotor.sincronizar { (lote: [EscaneoLocal]) async throws -> ResultadoSync in
            try await puertaApi.sincronizar(lote: lote)
        }
        sincronizando = false
        guard motor === delMotor else { return }
        fijarCola(delMotor.conteoDeCola())
        if !resumenSync.conflictos.isEmpty { conflictos = delMotor.conflictos() }
    }

    // MARK: Claves de firma: vencimiento y cierre

    /// Espera la hora `expiresAt` de las claves de la lista y, al llegar, las borra aunque nadie toque la pantalla.
    /// Compara contra el reloj real en tramos de un minuto como máximo: dormir el teléfono no atrasa el borrado.
    private func vigilarVencimiento(_ delMotor: MotorSinRedPuerta) {
        vigilante?.cancel()
        vigilante = nil
        guard let vence = delMotor.meta?.clavesVencenMs else { return }
        vigilante = Task { @MainActor () -> Void in
            while !Task.isCancelled {
                let espera = PuertaSinRed.esperaHastaVencer(ahoraMs: PuertaSinRed.ahoraMs(), vencenMs: vence)
                if espera <= 0 { break }
                try? await Task.sleep(nanoseconds: UInt64(espera) * 1_000_000)
            }
            if Task.isCancelled { return }
            if self.motor !== delMotor { return }
            await self.vencerClaves(delMotor)
        }
    }

    /// Llegó la hora de las claves: la lista sale de la memoria y del disco. Lo escaneado sin señal se sube primero (si
    /// hay red) y, ya sincronizado, también se borra.
    private func vencerClaves(_ delMotor: MotorSinRedPuerta) async {
        guard motor === delMotor else { return }
        delMotor.olvidarLista()
        if case .descargando = lista {
            // Otra descarga está en curso: ella pondrá la lista nueva.
        } else {
            lista = .sinDescargar
        }
        let almacen = delMotor.almacen
        await Task.detached(priority: .utility) { () -> Void in
            _ = almacen.borrar(.vencimiento)
        }.value
        guard motor === delMotor else { return }
        if hayRed {
            await sincronizarCola(delMotor)
            await Task.detached(priority: .utility) { () -> Void in
                _ = almacen.borrar(.vencimiento)
            }.value
        }
        guard motor === delMotor else { return }
        fijarCola(delMotor.conteoDeCola())
    }

    /// La app vuelve a primer plano (o la pantalla aparece): borra lo vencido y, si la lista bajó sin claves porque aún
    /// no era el día del evento y la función es hoy (o empieza en menos de 36 h), la vuelve a pedir.
    func alReanudar() {
        guard configurado else { return }
        let ahora = PuertaSinRed.ahoraMs()
        Task.detached(priority: .utility) { () -> Void in
            _ = BorradoPuerta.barrerVencidas(ahoraMs: ahora)
        }
        guard let actual = motor, let guardada = actual.meta else { return }
        if guardada.clavesVencidas(ahoraMs: ahora) {
            Task { await self.vencerClaves(actual) }
            return
        }
        if case .descargando = lista { return }
        if sincronizando { return }
        // Una lista que acaba de bajar no se pide otra vez cada vez que se abre la pantalla.
        if ahora - guardada.descargadoMs < 120_000 { return }
        let inicio = PuertaSinRed.milisDeIso(funcionActual?.inicio)
        if PuertaSinRed.debeVolverAPedirClaves(meta: guardada, inicioMs: inicio, hayRed: hayRed, ahoraMs: ahora) {
            trabajoDeLista?.cancel()
            trabajoDeLista = Task {
                await self.sincronizarCola(actual)
                await self.actualizarLista(actual, forzar: true)
            }
        }
    }

    /// `Application Support/puerta-sinred/<cuenta>/<función>` de una función de esta cuenta.
    private func carpetaDeFuncion(_ evento: String) -> URL {
        AlmacenSinRed.carpetaDe(usuarioId: usuarioId, eventId: evento)
    }

    /// ¿Esta carpeta es de la función que está abierta ahora?
    private func esDeLaFuncionAbierta(_ carpeta: URL) -> Bool {
        guard let id = eventoId else { return false }
        return carpeta.lastPathComponent == AlmacenSinRed.nombreSeguro(id)
    }

    /// Corre `trabajo` cuando termina el cierre anterior: dos cierres no mandan la misma cola dos veces.
    private func enCierreUnico(_ trabajo: @escaping @MainActor () async -> Void) async {
        let anterior = candadoDeCierre
        let esta = Task { @MainActor () -> Void in
            await anterior?.value
            await trabajo()
        }
        candadoDeCierre = esta
        await esta.value
    }

    /// Manda la cola de cada carpeta al servidor con un tope de tiempo: con la señal rota no se queda esperando.
    private func subirColas(_ carpetas: [URL], tope: Double) async {
        guard let puertaApi = puertaApi, hayRed else { return }
        let trabajo = Task { @MainActor () -> Void in
            for carpeta in carpetas {
                if Task.isCancelled { return }
                await self.subirCola(de: carpeta, con: puertaApi)
            }
        }
        let reloj = Task { @MainActor () -> Void in
            try? await Task.sleep(nanoseconds: UInt64(tope * 1_000_000_000))
            if Task.isCancelled { return }
            trabajo.cancel()
        }
        await trabajo.value
        reloj.cancel()
    }

    private func subirCola(de carpeta: URL, con puertaApi: PuertaApi) async {
        let suelto = MotorSinRedPuerta(eventId: "", almacen: AlmacenSinRed(carpeta: carpeta))
        _ = await suelto.sincronizar { (lote: [EscaneoLocal]) async throws -> ResultadoSync in
            try await puertaApi.sincronizar(lote: lote)
        }
    }

    /// Cierra funciones: primero sube lo escaneado sin señal (máximo 8 s en total) y DESPUÉS borra su lista y sus claves.
    /// Con `omitirSiAbierta`, una función que la persona volvió a abrir mientras tanto no se toca.
    private func cerrarCarpetas(_ carpetas: [URL], motivo: MotivoBorrado, omitirSiAbierta: Bool = true) async {
        await enCierreUnico {
            var porCerrar: [URL] = []
            for carpeta in carpetas {
                if omitirSiAbierta && self.esDeLaFuncionAbierta(carpeta) { continue }
                porCerrar.append(carpeta)
            }
            if porCerrar.isEmpty { return }
            await self.subirColas(porCerrar, tope: 8)
            var aBorrar: [URL] = []
            for carpeta in porCerrar {
                if omitirSiAbierta && self.esDeLaFuncionAbierta(carpeta) { continue }
                aBorrar.append(carpeta)
            }
            await Task.detached(priority: .utility) { () -> Void in
                for carpeta in aBorrar {
                    _ = AlmacenSinRed(carpeta: carpeta).borrar(motivo)
                }
            }.value
        }
    }

    /// Las funciones de esta cuenta que se quedaron abiertas (la app se cerró a medias) suben su cola y sueltan sus claves.
    private func cerrarFuncionesViejas(actual: String) async {
        if usuarioId.isEmpty { return }
        let nombreActual = AlmacenSinRed.nombreSeguro(actual)
        var viejas: [URL] = []
        for carpeta in BorradoPuerta.funciones(usuarioId: usuarioId) where carpeta.lastPathComponent != nombreActual {
            viejas.append(carpeta)
        }
        if viejas.isEmpty { return }
        await cerrarCarpetas(viejas, motivo: .otraFuncion)
    }

    /// Cerrar sesión: sube lo escaneado sin señal de TODAS las funciones de la cuenta (máximo 8 s) y borra sus listas y
    /// claves. Un segundo toque mientras se cierra espera al mismo cierre.
    func salirDeLaPuerta() async {
        if let enCurso = cierreDeSesion {
            await enCurso.value
            return
        }
        let cierre = Task { @MainActor () -> Void in
            let previo = self.trabajoDeLista
            previo?.cancel()
            self.trabajoDeLista = nil
            self.vigilante?.cancel()
            self.vigilante = nil
            self.motor?.olvidarLista()
            self.motor = nil
            self.lista = .sinDescargar
            self.fijarCola(.vacio, reiniciar: true)
            self.conflictos = []
            self.sincronizando = false
            self.entradaDeshacible = nil
            // Una descarga o un envío a medias termina de cancelarse antes de tocar los archivos.
            await previo?.value
            let carpetas = BorradoPuerta.funciones(usuarioId: self.usuarioId)
            await self.cerrarCarpetas(carpetas, motivo: .cerrarSesion, omitirSiAbierta: false)
        }
        cierreDeSesion = cierre
        await cierre.value
        cierreDeSesion = nil
    }

    // MARK: Buscar

    var consultaLimpia: String { consulta.trimmingCharacters(in: .whitespacesAndNewlines) }

    func buscar() async {
        guard let puertaApi = puertaApi, let evento = eventoId else { return }
        let q = consultaLimpia
        contadorBusquedas += 1
        let mio = contadorBusquedas
        guard q.count >= 2 else {
            busqueda = nil
            buscando = false
            return
        }
        buscando = true
        if busqueda?.valor == nil { busqueda = .cargando }
        do {
            let lista = try await puertaApi.buscar(eventId: evento, consulta: q)
            guard mio == contadorBusquedas else { return }
            busqueda = .listo(lista)
            buscando = false
        } catch {
            guard mio == contadorBusquedas else { return }
            buscando = false
            if esCancelacion(error) { return }
            busqueda = EstadoCarga<[PuertaBoletoBuscado]>.desde(error)
        }
    }

    func pedirAdmision(_ boleto: PuertaBoletoBuscado) {
        errorAdmision = nil
        porAdmitir = boleto
    }

    func cancelarAdmision() {
        if admitiendo { return }
        porAdmitir = nil
        errorAdmision = nil
    }

    /// «Dejar pasar» (o «Registrar salida») con el nombre del titular ya confirmado contra su identificación.
    func admitir(nombre: String) async {
        guard let puertaApi = puertaApi, let evento = eventoId, let boleto = porAdmitir else { return }
        let limpio = nombre.trimmingCharacters(in: .whitespacesAndNewlines)
        if limpio.isEmpty || admitiendo { return }
        admitiendo = true
        errorAdmision = nil
        let resultado = await puertaApi.admitirManual(
            eventId: evento, ticketId: boleto.id, nombre: limpio, modo: modo, usuarioId: usuarioId
        )
        admitiendo = false
        if evento != eventoId {
            // Cambió de función con la hoja abierta: el servidor ya respondió, el resultado se enseña igual.
            if case .aviso = resultado { return }
            mostrar(resultado, ajustaAforo: false)
            return
        }

        switch resultado {
        case .aviso(let aviso):
            // Sin señal o sin permiso: el boleto no se marcó; se queda la hoja para reintentar.
            errorAdmision = aviso.detalle
        case .rechazo(let rechazo) where rechazo.reintentable:
            errorAdmision = rechazo.detalle + " " + (rechazo.consejo ?? "")
        case .rechazo, .pase:
            porAdmitir = nil
            idDeLecturaEnCurso = boleto.id
            mostrar(resultado)
            if case .pase = resultado {
                // Ya entró: la búsqueda se refresca para que el estado del boleto quede al día.
                await buscar()
            }
        }
    }
}
