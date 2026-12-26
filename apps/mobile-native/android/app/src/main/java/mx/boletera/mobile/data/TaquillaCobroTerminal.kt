package mx.boletera.mobile.data

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/*
 * Cobro con terminal (tarjeta y mixto) en dos pasos (25-12-2026), gemelo de `TaquillaCobroTerminal.swift`.
 *
 * 1) «Confirmar total»: aparta, ensaya y asegura el apartado. Todavía no se toca la terminal.
 * 2) «Cobra $X en la terminal»: la venta queda congelada y guardada en el teléfono ANTES de enseñarse, así sobrevive a
 *    que la app se cierre, se gire o se apague. «Ya cobré» se anota en disco ANTES de enviar nada.
 *
 * Tras «Ya cobré» el aparato hace «anotar» y después el checkout, con la misma `clientSaleId`. La verdad de la venta vive
 * en el servidor: él decide si queda por devolver (409 VENTA_*); aquí solo se guarda lo necesario para volver a enviarla.
 * Sin red, o si el registro falla, se puede «Anotar para el gerente y seguir»: la caja queda libre y se registra sola.
 */
object CobroConTerminal {
    /** Sin red, tarjeta y mixto no se cobran en la app (el efectivo sin señal sigue igual). `false` lo revierte. */
    const val TARJETA_Y_MIXTO_BLOQUEADOS_SIN_RED = true
    const val SIN_CONEXION = "Sin conexión: cobra en efectivo o espera la señal"

    const val SIN_CONEXION_DETALLE = "Tarjeta y mixto necesitan señal."

    // Paso 1: «Confirmar total» (maqueta aprobada el 26-12-2026).
    const val CONFIRMAR = "Confirmar total"
    const val TITULO_TERMINAL = "Cobro con terminal bancaria"
    const val ANTES_DE_LA_TERMINAL = "Primero confirma el total. Todavía no pases la tarjeta."
    const val SIN_CONFIRMAR_NO_SE_USA = "La terminal no se puede usar sin confirmar el total."
    const val NO_PASO_TITULO = "No pasó: no se cobró nada"
    const val NO_PASO_DETALLE = "Los lugares siguen apartados. Intenta otra vez o cambia la forma de pago."
    const val CUBRE_EL_EFECTIVO = "El efectivo cubre todo"
    const val NO_CUADRA = "Las partes del pago no suman el total. No se tocó la terminal: toca «Confirmar total» otra vez."
    const val SIN_LUGARES = "Todavía no están apartados los lugares de esta venta. No se tocó la terminal."
    const val SERVIDOR_SIN_ENSAYO =
        "Falta una actualización para cobrar así. No se cobró: avisa al gerente."
    const val NO_SE_PUDO_GUARDAR = "No se pudo guardar en el teléfono. No pases la tarjeta todavía: vuelve a intentarlo."

    // Paso 2: «Cobra en la terminal».
    const val COBRA = "Cobra en la terminal"
    const val TOTAL_CONFIRMADO = "Total confirmado. Teclea esta cifra en la terminal."
    const val VENTA_FIJA = "La venta queda fija hasta que respondas."
    const val YA_COBRE = "Ya cobré"
    const val NO_PASO = "No pasó"
    const val PREGUNTA = "¿Se aprobó el cobro?"
    const val PREGUNTA_DETALLE = "La venta quedó guardada con la terminal abierta. Revisa la terminal antes de responder."
    const val CONFIRMAR_NO_PASO = "¿Seguro que la terminal no cobró?"
    const val CONFIRMAR_NO_PASO_DETALLE = "Si cobró y respondes que no, la venta se pierde."
    const val SI_NO_COBRO = "Sí, no cobró"
    const val VOLVER = "Volver"
    const val NO_SE_GUARDO_COBRADO = "No se pudo guardar en el teléfono. Toca «Ya cobré» otra vez."

    // El registro después de «Ya cobré».
    const val REGISTRANDO = "Registrando la venta…"
    const val SIN_SENAL = "Sin señal: la venta todavía no se registra."
    const val SIN_REGISTRAR = "Cobrado en la terminal, sin registrar"
    const val NO_ENTREGUES = "No entregues boletos todavía."
    const val NO_PUDIMOS = "No pudimos registrar la venta. No vuelvas a cobrar."
    const val REINTENTAR = "Reintentar el registro"
    const val ANOTAR = "Anotar para el gerente y seguir"
    const val ABRE_TURNO = "Abre tu turno para registrar la venta que ya cobró la terminal. No cobres otra vez."

    // «Anotar para el gerente».
    const val ANOTAR_TITULO = "Anotar para el gerente"
    const val CAMPO_REFERENCIA = "Referencia de la terminal"
    const val CAMPO_MOTIVO = "Si no hay referencia, escribe el motivo"
    const val EJEMPLO_MOTIVO = "Ej. la terminal no imprimió"
    const val SIN_BOLETOS = "El cliente no recibe boletos hasta que se registre."
    const val SE_REINTENTA = "Al volver la señal se intenta con la misma venta; si no se puede, queda por devolver."
    const val ANOTAR_Y_SEGUIR = "Anotar y seguir"
    const val FALTA_DATO = "Escribe la referencia de la terminal o un motivo."
    const val NO_SE_PUDO_ANOTAR = "No se pudo guardar en el teléfono. Vuelve a tocar «Anotar y seguir»."

    // Anotada, esperando señal.
    const val PENDIENTE = "Pendiente de registrar"
    const val PENDIENTE_SIN_BOLETOS = "El cliente todavía no tiene boletos:"
    const val SALEN_AL_REGISTRAR = "salen cuando la venta quede registrada."
    const val SE_REGISTRA_SOLA = "Cuando vuelva la señal se registra sola, con la misma venta."
    const val SI_NO_SE_PUEDE = "Si ya no se puede, queda por devolver."
    const val QUEDA_ANOTADO = "Queda anotado en esta caja. Para cerrar el corte, resuélvelo o usa el PIN de gerente."

    // Lo que dice el servidor de la venta, y la devolución.
    const val DE_OTRO_CAJERO =
        "Esta venta la cobró otro cajero: se registra cuando entre con su cuenta. Anótala para el gerente y sigue."
    const val YA_DEVUELTA = "Esa venta ya se devolvió: no se registra ni se devuelve otra vez."
    const val REGISTRADA_NO_DEVUELVAS = "La venta sí quedó registrada: no devuelvas el dinero."
    const val PIDE_PIN_PARA_DEVOLVER = "Sin referencia o en pago mixto: escribe el motivo y pide el PIN de gerente."
    const val SERVIDOR_PIDE_PIN = "Pide motivo y PIN de gerente para registrar esta devolución."
    const val DEVUELTA_PERO_REGISTRADA = "Se marcó devuelta, pero la venta aparece con boletos: avisa al gerente."
    const val SIN_COBRO = "El supervisor la marcó sin cobro: no devuelvas dinero."
    const val CON_REEMBOLSO =
        "La venta quedó registrada y ya tiene un reembolso: no devuelvas dinero. Revisa los boletos con el gerente."
    const val SIN_REVISAR_ANULADA =
        "La venta se anuló y todavía no se pudo revisar. No devuelvas dinero: se vuelve a intentar."
    const val RESUELTA_EN_CAJA = "Resuelta en caja desde «Por revisar»: no devolver otra vez."

    /** Solo con la orden cancelada o fallida queda dinero sin boletos; una reembolsada ya se devolvió. */
    val ORDEN_SIN_VENTA = setOf("CANCELLED", "FAILED", "PENDING_REFUND")
    const val MONTO_POR_CONFIRMAR = "Monto por confirmar"
    const val SIN_REVISAR_EN_SERVIDOR =
        "No se pudieron revisar las ventas del turno. Reintenta, o cierra con PIN de gerente."
    const val NO_SE_GUARDO_LA_DEVOLUCION = "No se pudo guardar la devolución. Avisa a tu gerente antes de cerrar el turno."
    const val NO_SE_PUDO_QUITAR = "No se pudo guardar en el teléfono. Toca «No pasó» otra vez."

    // Cerrar el turno con cobros sin registrar.
    const val MOTIVO_DEL_CIERRE = "Cobro en terminal sin registrar"
    const val FALTA_EL_PIN_PARA_CERRAR = "Cerrar con cobros sin registrar pide el PIN de gerente."

    /** Sin importe: la app no suma dinero; lo que hay por registrar lo dice el corte. */
    fun avisoDeCierre(cuantos: Int) =
        (if (cuantos == 1) "Queda 1 cobro de terminal sin registrar" else "Quedan $cuantos cobros de terminal sin registrar") +
            ". Cerrar pide el PIN de gerente y queda anotado en el corte."
    const val SIGUIENTE_VENTA = "Siguiente venta"
    const val REINTENTAR_AHORA = "Reintentar ahora"

    fun conTarjeta(efectivo: String, total: String) = "Con tarjeta. En efectivo recibiste $efectivo de un total de $total."
    fun cobradosEnLaTerminal(monto: String) = "$monto cobrados en la terminal"
    fun referenciaDe(referencia: String?, motivo: String?) =
        if (referencia.isNullOrBlank()) "Sin referencia: ${motivo.orEmpty().trimEnd('.')}." else "Referencia de terminal $referencia."
    fun apartadosHasta(hora: String) = "Los lugares siguen apartados hasta las $hora."
    fun seRegistro(folio: String) = "Se registró la venta anotada ($folio). Entrega sus boletos."
    const val ANOTADA_POR_DEVOLVER = "Una venta anotada ya no se pudo registrar: quedó por devolver."

    fun sinRed(metodo: MetodoPago, cortesia: Boolean, sinConexion: Boolean): Boolean =
        TARJETA_Y_MIXTO_BLOQUEADOS_SIN_RED && sinConexion && exigeTotalConfirmado(metodo, cortesia)

    /** Lo que va a la terminal: con las partes del servidor (`cashDue`); sin ellas, el total menos el efectivo tecleado. */
    fun parteDeTarjeta(metodo: MetodoPago, total: Double, cashDue: Double?, efectivoTecleado: Double?): Double? =
        when (metodo) {
            MetodoPago.TARJETA -> total
            // En mixto solo manda lo que el API confirmó en efectivo. Sin eso no hay cifra para la terminal (null), salvo que
            // lo tecleado ya cubra el total: ahí no hay nada que cobrar con tarjeta.
            MetodoPago.MIXTO -> cashDue?.takeIf { it > 0.004 }?.let { redondear2(maxOf(0.0, total - it)) }
                ?: if (efectivoTecleado != null && efectivoTecleado >= total - 0.004) 0.0 else null
            MetodoPago.EFECTIVO -> 0.0
        }

    /**
     * ¿Se puede enseñar «Cobra $X en la terminal»? Solo con red, con los lugares de ESTA venta apartados (uno por boleto)
     * y un ensayo vigente de ESOS lugares y ESA forma (el mixto, como mixto). Se pregunta al confirmar y justo antes.
     */
    fun puedeAbrirTerminal(
        sinConexion: Boolean,
        lugares: List<String>,
        boletos: Int,
        claveEnsayada: String?,
        claveActual: String?,
        confirmadoMs: Long,
        ahoraMs: Long,
        tarjeta: Double,
    ): Boolean =
        !sinConexion && boletos > 0 && lugares.size == boletos && claveEnsayada != null && claveEnsayada == claveActual &&
            confirmacionVigente(confirmadoMs, ahoraMs) && tarjeta > 0.004

    // ── Lo que contesta el servidor sobre la venta ──

    const val CODIGO_ANULADA = "VENTA_ANULADA"
    const val CODIGO_POR_DEVOLVER = "VENTA_POR_DEVOLVER"
    const val CODIGO_DEVUELTA = "VENTA_DEVUELTA"
    const val CODIGO_TRANSICION = "TRANSICION_INVALIDA"
    const val CODIGO_DISTINTA = "DEVOLUCION_DISTINTA"
    const val CODIGO_REEMBOLSO = "REEMBOLSO_EN_CURSO"
    const val CODIGO_SUBIENDO = "SALE_SYNCING"
    const val CODIGO_FALTA_DEL_CAJON = "FALTA_DEL_CAJON"
    const val CODIGO_PIN = "PIN_REQUERIDO"
    const val CODIGO_MOTIVO = "MOTIVO_REQUERIDO"

    /** El cierre volvió a contar y algo cambió: se enseña el corte otra vez antes de cerrar. */
    const val CODIGO_CORTE_CAMBIO = "CORTE_CAMBIO"
    const val CORTE_CAMBIO = "El corte cambió: se anotó una devolución. Revisa las cifras y vuelve a cerrar."
    const val SIN_PARTE_DE_TARJETA = "No se confirmó cuánto va a la tarjeta. Confirma el total otra vez."
    const val FALTA_EL_MOTIVO = "Escribe el motivo de la devolución."
    const val FALTA_REFERENCIA_O_MOTIVO = "Escribe la referencia de la devolución o, si no hay, el motivo."
    const val NO_SE_PUDO_REGISTRAR_ESTA = "No se pudo registrar una devolución. El gerente la registra desde el Corte."

    fun botonYaDevolvi(monto: String) = "Ya devolví $monto"

    fun porDevolverAsi(efectivo: String, tarjeta: String) =
        "Por devolver: $efectivo en efectivo del cajón y $tarjeta a la tarjeta. Revisa y toca otra vez."

    const val COMO_SE_DEVUELVE = "¿Cómo se devuelve la parte de tarjeta?"
    const val A_LA_TARJETA = "A la tarjeta"
    const val EN_EFECTIVO_DEL_CAJON = "En efectivo del cajón"
    const val NO_ANULES = "No anules el cobro en la terminal. Si ya lo anulaste, no entregues efectivo: elige «A la tarjeta»."
    const val DI_COMO_SE_DEVUELVE = "Di cómo se devuelve: a la tarjeta o en efectivo del cajón."
    const val CUANTO_DEVUELVES = "Cuánto devuelves"
    const val ESCRIBE_EL_MONTO = "Escribe cuánto devuelves."
    const val MAS_QUE_LA_VENTA = "Es más que el monto de la venta: revísalo antes de mandar."
    const val NO_SE_PUEDE_DESDE_AQUI = "Esta devolución no se puede hacer desde aquí todavía. Pídela a tu gerente."
    const val DEMASIADOS_INTENTOS = "Demasiados intentos seguidos. Espera un minuto y vuelve a tocar."
    const val PANEL_DEVOLVIENDO = "El panel ya está devolviendo esa venta. No la devuelvas otra vez."
    const val SE_ESTA_SUBIENDO = "La venta se está subiendo. Vuelve a intentar en un momento."
    const val YA_ANOTADA_DISTINTA = "Esa devolución ya se había anotado con otros datos. No entregues más dinero: avisa al gerente."
    const val FALTA_LA_DIFERENCIA = "Todavía falta devolver esta parte."
    const val YA_ESTABA_DEVUELTA = "Ya estaba devuelta. No entregues dinero."
    const val SIN_ASENTAR = "No se registró salida de efectivo: ya estaba devuelta. Si entregaste dinero, avisa a tu gerente."
    const val REGISTRAR_DEVOLUCION = "Registrar devolución"
    const val FALTA_REGISTRAR_DETALLE = "Ya se le devolvió al cliente. Falta registrarlo: lo autoriza el gerente."
    const val ESCRIBE_MOTIVO_Y_PIN = "Escribe el motivo y pide el PIN de gerente."
    const val SIN_SENAL_PARA_REGISTRAR = "Sin señal: regístrala cuando vuelva."
    const val NO_SE_PUEDE_ANOTAR = "Todavía no se puede registrar. Dile a tu gerente que ya la devolviste."
    const val SIN_REGISTRAR_NO_SALEN = "Hay ventas que todavía no aparecen en el turno. Se suman solas al registrarse."

    fun todaviaFalta(monto: String) = "Todavía falta devolver $monto. Lo resuelve el gerente."

    const val EFECTIVO_SIN_BOLETO = "Efectivo cobrado sin boleto"
    const val LA_REGISTRA_EL_GERENTE = "Esta venta la registra el gerente."
    const val CIERRE_CON_POR_REGISTRAR = "Hay devoluciones por registrar. Para cerrar, el gerente autoriza con su PIN."
    const val CODIGO_PIN_GERENTE = "PIN_GERENTE_REQUERIDO"
    /** El turno que cobró ya cerró: con PIN de gerente. */
    const val CODIGO_TURNO_CERRADO = "TURNO_CERRADO"
    const val DEVOLUCIONES_SIN_PIN = "Devoluciones sin PIN"

    fun porRegistrarConImporte(cuantas: Int, importe: String) = "Devoluciones por registrar: $cuantas · $importe"

    fun devueltoSinRegistrar(importe: String) = "$importe · devuelto, falta registrar la devolución"

    const val CUANTO_EN_EFECTIVO = "¿Cuánto se cobró en efectivo?"
    const val CUANTO_A_LA_TARJETA = "¿Cuánto con tarjeta?"
    const val ESCRIBE_EL_REPARTO = "Escribe cuánto se cobró en efectivo y cuánto con tarjeta."
    const val QUEDA_POR_REGISTRAR = "Sin conexión: quedará en «Devoluciones por registrar» hasta que la registre el gerente."
    const val DEVOLUCIONES_POR_REGISTRAR = "Devoluciones por registrar"
    const val DEVUELTO_DEL_CAJON = "− Devuelto del cajón"
    const val REVISADA_DEVUELTA = "Una venta por revisar ya estaba devuelta. No entregues dinero."
    const val REVISADA_REGISTRADA = "Una venta por revisar sí quedó registrada. No devuelvas dinero."
    const val TURNO_YA_CERRADO = "Ese turno ya estaba cerrado."
    const val MOTIVO_SIN_LEER = "No se pudieron leer las ventas del turno"
    const val CODIGO_REPARTO_REQUERIDO = "REPARTO_REQUERIDO"
    const val CODIGO_REPARTO_NO_CUADRA = "REPARTO_NO_CUADRA"

    fun porRegistrar(cuantas: Int) = "Devoluciones por registrar: $cuantas"

    fun tienenQueSumar(total: String) = "Las dos cifras tienen que sumar $total."

    /** Una de las dos partes del reparto: puede ser cero. */
    fun parteTecleada(texto: String): Double? = montoTecleado(texto)

    /** Lo que se cobró de cada forma suma el total; sin total conocido basta con las dos cifras. */
    fun repartoCuadra(efectivo: Double?, tarjeta: Double?, total: Double?) =
        efectivo != null && tarjeta != null && (total == null || kotlin.math.abs(efectivo + tarjeta - total) < 0.005)

    fun salioDelCajon(monto: String) = "Salió del cajón: $monto."

    /** «1,500.50» → 1500.5; null si no es un monto. */
    fun montoTecleado(texto: String): Double? {
        val limpio = texto.trim()
        // Coma con una o dos cifras al final es el decimal («1500,50»); las demás separan miles.
        val normal = if (Regex(",\\d{1,2}$").containsMatchIn(limpio)) {
            limpio.replace(".", "").let { it.substringBeforeLast(",").replace(",", "") + "." + it.substringAfterLast(",") }
        } else {
            limpio.replace(",", "")
        }
        return normal.toDoubleOrNull()?.takeIf { it > 0 && it < 10_000_000 }?.let { redondear2(it) }
    }

    /**
     * Con estos 409 la venta ya no se va a registrar. Todo lo demás se vuelve a intentar con la misma clave: quien decide
     * que algo queda por devolver es el servidor.
     */
    private val CODIGOS_FINALES = setOf(
        CODIGO_ANULADA, CODIGO_POR_DEVOLVER, CODIGO_DEVUELTA,
        CodigosDeCobro.TOTAL_CAMBIADO, CodigosDeCobro.POR_DEVOLVER, CodigosDeCobro.VENTA_FALLIDA,
    )

    fun codigoDe(e: Throwable): String? = (e as? ApiException)?.let { codigoDeCuerpo(it.body) ?: it.errorCode }

    /** El `code` del 409 si con él la venta ya no se registra; null = sigue pendiente. */
    fun codigoFinal(e: Throwable): String? {
        if ((e as? ApiException)?.code != 409) return null
        return codigoDe(e)?.takeIf { it in CODIGOS_FINALES }
    }

    /** Red, sesión o servidor caído: se vuelve a intentar tal cual. */
    fun esPasajero(e: Throwable): Boolean {
        val api = e as? ApiException ?: return true
        return api.code == 0 || api.code == 401 || api.code == 408 || api.code == 429 || api.code >= 500
    }

    fun formaDe(metodo: MetodoPago): String = if (metodo == MetodoPago.MIXTO) "MIXED" else "CARD"

    /** `POST taquilla/ventas/:clientSaleId/anotar`. El monto va en pesos; sin `moneda` manda la del evento. */
    fun cuerpoAnotar(c: CobroEnTerminal): JSONObject {
        val o = JSONObject()
            .put("terminalId", c.terminalId)
            .put("sessionId", c.sessionId)
            .put("monto", c.total)
            .put("forma", formaDe(c.forma))
            // Lo que entró al cajón: la parte en efectivo de una mixta; con tarjeta, 0.
            .put("efectivo", c.efectivo)
        if (!c.referencia.isNullOrEmpty()) {
            o.put("referencia", c.referencia)
        } else if (!c.motivo.isNullOrEmpty()) {
            o.put("sinReferenciaMotivo", c.motivo)
        }
        val apartados = c.apartados()
        if (apartados.isNotEmpty()) o.put("holdIds", JSONArray(apartados))
        return o
    }

    /** Efectivo, mixto o sin referencia de la devolución piden PIN de gerente y motivo. */
    fun pidePinAlDevolver(d: DevolucionPendiente, referencia: String): Boolean =
        d.efectivo > 0.004 || d.mixtoSinReparto || referencia.isBlank()

    /** `anotar` de una mixta que el API no conoce: hace falta para devolverla por partes. */
    fun cuerpoAnotarDevolucion(d: DevolucionPendiente, terminalId: String, pin: String = ""): JSONObject? {
        val efectivo = d.cobroEfectivo ?: d.efectivo
        val tarjeta = d.cobroTarjeta ?: d.tarjeta
        val sesion = d.sessionId ?: return null
        if (efectivo <= 0.004 || tarjeta <= 0.004 || (d.mixtoSinReparto && d.cobroEfectivo == null)) return null
        val o = JSONObject()
            .put("terminalId", d.terminalId?.ifBlank { null } ?: terminalId)
            .put("sessionId", sesion)
            .put("monto", redondear2(efectivo + tarjeta))
            .put("forma", "MIXED")
            .put("efectivo", efectivo)
        d.referencia?.takeIf { it.isNotBlank() }?.let { o.put("referencia", it) }
        // Con el turno ya cerrado el API solo la anota con PIN de gerente.
        if (pin.isNotEmpty()) o.put("managerPin", pin)
        return o
    }

    fun formaDeDevolucion(d: DevolucionPendiente): String = when {
        d.mixtoSinReparto || d.repartidaAMano -> "MIXED"
        d.montoPorConfirmar -> if (d.origen == OrigenDeDevolucion.SERVIDOR) "CASH" else "CARD"
        d.tarjeta <= 0.004 -> "CASH"
        d.efectivo > 0.004 -> "MIXED"
        else -> "CARD"
    }

    /** `POST taquilla/ventas/:clientSaleId/devolver`. Con monto, forma y turno también anota una venta que el servidor no vio. */
    fun cuerposDevolver(
        d: DevolucionPendiente, terminalId: String, referencia: String, motivo: String, pin: String,
        /** Se sube lo que se anotó sin conexión: sin PIN, y el API lo deja por registrar si no es de tarjeta propia. */
        sinConexion: Boolean = false,
    ): List<JSONObject> {
        // Cómo se COBRÓ una mixta: lo escrito por el gerente o lo que este teléfono guardó. Si el API ya lo sabe, lo ignora.
        val cobro = when {
            d.cobroEfectivo != null && d.cobroTarjeta != null -> d.cobroEfectivo to d.cobroTarjeta
            !d.mixtoSinReparto && d.efectivo > 0.004 && d.tarjeta > 0.004 -> d.efectivo to d.tarjeta
            else -> null
        }
        fun cuerpo(llave: String?, monto: Double?, delCajon: Boolean?, ref: String): JSONObject {
            // `terminalId` es la caja que devuelve, no la que cobró.
            val o = JSONObject().put("terminalId", terminalId.ifBlank { d.terminalId.orEmpty() }).put("forma", formaDeDevolucion(d))
            llave?.let { o.put("devolucionId", it) }
            o.put("moneda", d.moneda)
            cobro?.let { o.put("cobroEfectivo", it.first).put("cobroTarjeta", it.second) }
            // Sin saber cuánto se cobró no se inventa un monto: se manda lo que tecleó el cajero.
            monto?.let { o.put("monto", it) }
            delCajon?.let { o.put("delCajon", it) }
            d.sessionId?.let { o.put("sessionId", it) }
            if (ref.isNotEmpty()) o.put("referencia", ref)
            if (motivo.isNotEmpty()) o.put("motivo", motivo)
            if (pin.isNotEmpty()) o.put("managerPin", pin)
            if (sinConexion && pin.isEmpty()) o.put("anotadaSinRed", true)
            // Solo lo anotado sin conexión lo trae: el turno en que de verdad salió el dinero, también al registrarlo con PIN.
            d.devueltaEnTurno?.let { o.put("devueltaEnTurno", it) }
            return o
        }
        // Reparto escrito por el gerente: dos devoluciones, tal como se cobró. Lo que de verdad falta lo dice el API.
        if (d.cobroEfectivo != null && d.cobroTarjeta != null) {
            return listOf(
                cuerpo(d.devolucionIdEfectivo, d.cobroEfectivo, true, ""),
                cuerpo(d.devolucionId, d.cobroTarjeta, d.delCajon ?: false, referencia),
            )
        }
        // Una mixta con las dos partes conocidas son dos devoluciones: el efectivo sale del cajón; la tarjeta, como diga el cajero.
        if (!d.mixtoSinReparto && !d.montoPorConfirmar && d.efectivo > 0.004 && d.tarjeta > 0.004) {
            return listOf(
                cuerpo(d.devolucionIdEfectivo, d.efectivo, true, ""),
                cuerpo(d.devolucionId, d.tarjeta, d.delCajon ?: false, referencia),
            )
        }
        // De una mixta a la que solo le queda el efectivo: sale del cajón.
        val soloEfectivo = !d.mixtoSinReparto && !d.montoPorConfirmar && d.efectivo > 0.004 && d.tarjeta <= 0.004
        val monto = if (d.montoPorConfirmar) d.montoTecleado else d.monto
        return listOf(cuerpo(d.devolucionId, monto, d.delCajon ?: if (soloEfectivo) true else null, referencia))
    }
}

/** Lo que contesta `devolver`: cuánto salió del cajón y cuánto falta todavía. */
data class RespuestaDevolucion(
    val montoDelCajon: Double? = null,
    val porDevolver: Double? = null,
    /** El reparto de lo que falta, cuando el API lo sabe. */
    val porDevolverEfectivo: Double? = null,
    val porDevolverTarjeta: Double? = null,
    /** Pesos ya devueltos que un gerente todavía no registra. */
    val porRegistrar: Double? = null,
)

fun parseRespuestaDevolucion(raw: String): RespuestaDevolucion {
    val o = runCatching { JSONObject(raw) }.getOrNull() ?: return RespuestaDevolucion()
    fun numero(k: String) = (o.opt(k) as? Number)?.toDouble()?.takeIf { it.isFinite() }
    val reparto = o.optJSONObject("reparto")
    fun parte(k: String) = (reparto?.opt(k) as? Number)?.toDouble()?.takeIf { it.isFinite() }
    return RespuestaDevolucion(
        numero("montoDelCajon"), numero("porDevolver"), parte("porDevolverEfectivo"), parte("porDevolverTarjeta"), numero("porRegistrar"),
    )
}

/** Qué pasa con un cobro ya guardado. */
enum class PasoDeCobro {
    /** Se enseñó «Cobra $X en la terminal» y todavía no se sabe si cobró. */
    EN_TERMINAL,

    /** La cajera dijo «Ya cobré»: falta registrar la venta. */
    COBRADA,

    /** Anotada para el gerente: la caja quedó libre y se registra sola cuando vuelva la señal. */
    ANOTADA,
}

/** Lo que se enseña de la venta congelada (también después de cerrar la app). */
data class ResumenDeCobro(
    /** «sáb 27 feb · 21:00 · Noche de Boleros». */
    val funcion: String,
    /** «Platea baja · Fila F · Asiento 11». */
    val lugares: String,
    val zona: String,
    val asientos: List<String>,
    val boletos: Int,
    val subtotal: Double,
    val cargos: Double,
    val impuestos: Double,
    val descuento: Double,
    /** Hasta cuándo siguen apartados (ISO), si el servidor lo dijo. */
    val venceIso: String? = null,
) {
    fun aJson(): JSONObject = JSONObject()
        .put("event", funcion)
        .put("places", lugares)
        .put("zone", zona)
        .put("seats", JSONArray(asientos))
        .put("tickets", boletos)
        .put("subtotal", subtotal)
        .put("fees", cargos)
        .put("taxes", impuestos)
        .put("discount", descuento)
        .put("expiresAt", venceIso)

    companion object {
        fun deJson(j: JSONObject?): ResumenDeCobro {
            val o = j ?: JSONObject()
            val asientos = o.optJSONArray("seats")
            return ResumenDeCobro(
                funcion = o.optString("event"),
                lugares = o.optString("places"),
                zona = o.optString("zone"),
                asientos = if (asientos == null) emptyList() else (0 until asientos.length()).map { asientos.optString(it) },
                boletos = o.optInt("tickets", 0),
                subtotal = o.optDouble("subtotal", 0.0),
                cargos = o.optDouble("fees", 0.0),
                impuestos = o.optDouble("taxes", 0.0),
                descuento = o.optDouble("discount", 0.0),
                venceIso = o.textoDeCobro("expiresAt"),
            )
        }
    }
}

/** La venta con la terminal de por medio, tal como se va a registrar. */
data class CobroEnTerminal(
    val clientSaleId: String,
    val organizationId: String,
    val terminalId: String,
    val sessionId: String,
    /** Cuerpo de `POST taquilla/checkout` exactamente como se registrará. */
    val cuerpo: String,
    val forma: MetodoPago,
    val total: Double,
    val tarjeta: Double,
    val efectivo: Double,
    val moneda: String,
    val resumen: ResumenDeCobro,
    val creadaIso: String,
    val paso: PasoDeCobro = PasoDeCobro.EN_TERMINAL,
    val referencia: String? = null,
    val motivo: String? = null,
    /** Quién cobró. */
    val cajeroId: String = "",
    /** El servidor ya sabe de esta venta (contestó a «anotar»). */
    val enServidor: Boolean = false,
    /** Ya viajó en un corte: no vuelve a pedir el PIN al cerrar. */
    val reportada: Boolean = false,
) {
    fun aJson(): JSONObject = JSONObject()
        .put("clientSaleId", clientSaleId)
        .put("organizationId", organizationId)
        .put("terminalId", terminalId)
        .put("sessionId", sessionId)
        .put("body", cuerpo)
        .put("method", forma.name)
        .put("total", total)
        .put("card", tarjeta)
        .put("cash", efectivo)
        .put("currency", moneda)
        .put("summary", resumen.aJson())
        .put("createdAt", creadaIso)
        .put("step", paso.name)
        .put("reference", referencia)
        .put("reason", motivo)
        .put("cashierId", cajeroId)
        .put("onServer", enServidor)
        .put("reported", reportada)

    /** Los apartados con los que salió: si no pasó, se devuelven. */
    fun apartados(): List<String> = runCatching {
        val a = JSONObject(cuerpo).getJSONObject("checkoutData").optJSONArray("holdIds") ?: JSONArray()
        (0 until a.length()).map { a.getString(it) }
    }.getOrDefault(emptyList())

    /** El cuerpo con el que se registra: siempre la misma clave de venta, la misma terminal, el mismo turno y los mismos lugares. */
    fun cuerpoParaRegistrar(): JSONObject = JSONObject(cuerpo)

    companion object {
        /** Null si el dato no sirve: un dato dañado nunca rompe la caja. */
        fun deJson(j: JSONObject?): CobroEnTerminal? {
            if (j == null) return null
            return runCatching {
                CobroEnTerminal(
                    clientSaleId = j.getString("clientSaleId").also { require(it.isNotBlank()) },
                    organizationId = j.optString("organizationId"),
                    terminalId = j.getString("terminalId"),
                    sessionId = j.getString("sessionId"),
                    cuerpo = j.getString("body").also { JSONObject(it).getJSONObject("checkoutData") },
                    forma = MetodoPago.valueOf(j.getString("method")),
                    total = j.getDouble("total"),
                    tarjeta = j.getDouble("card"),
                    efectivo = j.getDouble("cash"),
                    moneda = j.optString("currency").ifBlank { "MXN" },
                    resumen = ResumenDeCobro.deJson(j.optJSONObject("summary")),
                    creadaIso = j.getString("createdAt"),
                    paso = PasoDeCobro.valueOf(j.getString("step")),
                    referencia = j.textoDeCobro("reference"),
                    motivo = j.textoDeCobro("reason"),
                    cajeroId = j.optString("cashierId"),
                    enServidor = j.optBoolean("onServer"),
                    reportada = j.optBoolean("reported"),
                )
            }.getOrNull()
        }
    }
}

/** Qué dice el servidor de una venta de caja. */
enum class EstadoDeVenta { REGISTRADA, SIN_REGISTRAR, POR_DEVOLVER, DEVUELTA, ANULADA }

/** Una fila de `GET taquilla/ventas?sessionId=`. */
data class VentaDeCaja(
    val clientSaleId: String,
    val estado: EstadoDeVenta,
    /** Null = «monto por confirmar»: nadie sabe cuánto se cobró. */
    val monto: Double? = null,
    val moneda: String = "MXN",
    val forma: String = "CARD",
    val referencia: String? = null,
    val motivo: String? = null,
    val devolucionReferencia: String? = null,
    val terminalId: String? = null,
    val sessionId: String? = null,
    val cajeroId: String? = null,
    val creada: String = "",
    /** Anulada porque no hubo cobro: no hay nada que devolver. */
    val sinCobro: Boolean = false,
    /** `porDevolver: null` dicho por el servidor: nadie sabe cuánto falta. */
    val porConfirmar: Boolean = false,
    /** Lo que falta por devolver según el servidor; manda sobre `monto`. */
    val porDevolver: Double? = null,
    /** `repartoConocido` del API; null si no viene. */
    val repartoConocido: Boolean? = null,
    val porDevolverEfectivo: Double? = null,
    val porDevolverTarjeta: Double? = null,
    /** Pesos ya devueltos que un gerente todavía no registra: no se vuelven a pedir. */
    val porRegistrar: Double = 0.0,
)

/** `{ ventas: [...] }`; una fila que no se entienda se salta. */
fun parseVentasDeCaja(raw: String): List<VentaDeCaja> {
    val arr = JSONObject(raw).optJSONArray("ventas") ?: return emptyList()
    return (0 until arr.length()).mapNotNull { i ->
        val o = arr.optJSONObject(i) ?: return@mapNotNull null
        val id = o.textoDeCobro("clientSaleId") ?: return@mapNotNull null
        val estado = EstadoDeVenta.entries.firstOrNull { it.name == o.textoDeCobro("estado") } ?: return@mapNotNull null
        VentaDeCaja(
            clientSaleId = id,
            estado = estado,
            monto = o.optNumeroOrNull("monto"),
            moneda = o.textoDeCobro("moneda") ?: "MXN",
            forma = o.textoDeCobro("forma") ?: "CARD",
            referencia = o.textoDeCobro("referencia"),
            motivo = o.textoDeCobro("motivo"),
            devolucionReferencia = o.textoDeCobro("devolucionReferencia"),
            terminalId = o.textoDeCobro("terminalId"),
            sessionId = o.textoDeCobro("sessionId"),
            cajeroId = o.textoDeCobro("cashierId"),
            creada = o.textoDeCobro("creada").orEmpty(),
            sinCobro = o.optBoolean("sinCobro"),
            porDevolver = o.optNumeroOrNull("porDevolver"),
            porConfirmar = o.has("porDevolver") && o.isNull("porDevolver"),
            repartoConocido = if (o.has("repartoConocido") && !o.isNull("repartoConocido")) o.optBoolean("repartoConocido") else null,
            porDevolverEfectivo = o.optJSONObject("reparto")?.optNumeroOrNull("porDevolverEfectivo"),
            porDevolverTarjeta = o.optJSONObject("reparto")?.optNumeroOrNull("porDevolverTarjeta"),
            porRegistrar = o.optNumeroOrNull("porRegistrar") ?: 0.0,
        )
    }
}

/** Dónde se guardan: SharedPreferences en el teléfono; en memoria en las pruebas. */
interface AlmacenDeCobros {
    fun leer(): String?

    /** False si no quedó escrito. */
    fun escribir(json: String): Boolean

    /** Deja una copia aparte de lo que no se pudo leer, antes de escribir encima. */
    fun apartar(json: String)
}

/** Los cobros de ESTE teléfono (el dinero está en esta caja). Con `commit`: si la app muere justo después, siguen ahí. */
class AlmacenPrefsDeCobros(context: Context) : AlmacenDeCobros {
    private val prefs = context.applicationContext.getSharedPreferences("boletera_taquilla_terminal", Context.MODE_PRIVATE)
    override fun leer(): String? = prefs.getString("cobros", null)
    override fun escribir(json: String): Boolean = prefs.edit().putString("cobros", json).commit()
    override fun apartar(json: String) {
        prefs.edit().putString("cobros.danado-${System.currentTimeMillis()}", json).commit()
    }
}

class CobrosEnTerminal(private val almacen: AlmacenDeCobros, private val organizationId: String) {

    private fun todos(): List<CobroEnTerminal> {
        val raw = runCatching { almacen.leer() }.getOrNull()
        if (raw.isNullOrBlank()) return emptyList()
        val arr = runCatching { JSONArray(raw) }.getOrNull() ?: return emptyList()
        return (0 until arr.length()).mapNotNull { CobroEnTerminal.deJson(arr.optJSONObject(it)) }.sortedBy { it.creadaIso }
    }

    private fun propios() = todos().filter { it.organizationId == organizationId }

    /** El cobro que ocupa la caja: hasta contestarlo no se arma ni se cobra otra venta. */
    fun abierto(): CobroEnTerminal? = propios().firstOrNull { it.paso != PasoDeCobro.ANOTADA }

    fun anotados(): List<CobroEnTerminal> = propios().filter { it.paso == PasoDeCobro.ANOTADA }

    fun guardado(clientSaleId: String): CobroEnTerminal? = propios().firstOrNull { it.clientSaleId == clientSaleId }

    /** Agrega o reemplaza el de la misma clave. False = no quedó en disco. */
    fun guardar(c: CobroEnTerminal): Boolean = escribir(todos().filterNot { it.clientSaleId == c.clientSaleId } + c)

    fun quitar(clientSaleId: String): Boolean = escribir(todos().filterNot { it.clientSaleId == clientSaleId })

    private fun escribir(lista: List<CobroEnTerminal>): Boolean {
        // Lo que no se pudo leer puede ser un cobro: no se pisa sin dejar copia.
        val viejos = runCatching { almacen.leer() }.getOrNull()
        if (!viejos.isNullOrBlank()) {
            val leidos = runCatching { JSONArray(viejos) }.getOrNull()
            if (leidos == null || (0 until leidos.length()).any { CobroEnTerminal.deJson(leidos.optJSONObject(it)) == null }) {
                runCatching { almacen.apartar(viejos) }
            }
        }
        val arr = JSONArray()
        lista.forEach { arr.put(it.aJson()) }
        return runCatching { almacen.escribir(arr.toString()) }.getOrDefault(false)
    }
}

/**
 * Lo que el corte debe conocer antes de cerrar (`pendientes` de `POST taquilla/session/end`): los cobros sin registrar, los
 * casos por devolver que todavía no se reportan y las ventas que el servidor tiene sin registrar y este teléfono no.
 */
fun ventasParaElCorte(
    cobros: List<CobroEnTerminal>,
    casos: List<DevolucionPendiente>,
    cajeroId: String,
    delServidor: List<VentaDeCaja> = emptyList(),
): JSONArray {
    val arr = JSONArray()
    cobros.forEach { c ->
        val comprador = runCatching { JSONObject(c.cuerpo).getJSONObject("checkoutData").optString("buyerName") }.getOrDefault("")
        arr.put(
            JSONObject()
                .put("clientSaleId", c.clientSaleId)
                .put("total", c.total)
                .put("forma", if (c.forma == MetodoPago.MIXTO) "MIXED" else "CARD")
                .put("creada", c.creadaIso)
                .put("cliente", comprador)
                .put("detalle", c.resumen.lugares)
                .put("razon", "Sin registrar. " + CobroConTerminal.referenciaDe(c.referencia, c.motivo))
                .put("vendedorId", c.cajeroId.ifBlank { cajeroId }),
        )
    }
    casosPorReportar(casos).forEach { d ->
        val estado = if (d.devueltoIso == null) {
            "Cobrado sin boleto, por devolver."
        } else {
            "Ya devuelto: falta registrarlo. No devuelvas otra vez." +
                d.referenciaDevolucion?.let { " Ref. de devolución $it." }.orEmpty()
        }
        arr.put(
            JSONObject()
                .put("clientSaleId", d.clientSaleId)
                .put("total", d.monto.takeIf { !d.montoPorConfirmar })
                .put("forma", CobroConTerminal.formaDeDevolucion(d))
                .put("creada", d.creadaIso)
                .put("detalle", d.lugares.orEmpty())
                .put(
                    "razon",
                    listOfNotNull(estado, d.referencia?.let { "Referencia de terminal $it." }, d.motivo).joinToString(" "),
                )
                .put("vendedorId", d.cajeroId ?: cajeroId),
        )
    }
    delServidor.forEach { v ->
        arr.put(
            JSONObject()
                .put("clientSaleId", v.clientSaleId)
                .put("total", v.monto)
                .put("forma", v.forma)
                .put("creada", v.creada)
                .put("razon", "Sin registrar.")
                .put("vendedorId", v.cajeroId ?: cajeroId),
        )
    }
    return arr
}

/**
 * Lo que ningún corte ha recibido: dinero sin boletos que sigue sin devolver, o devuelto sin que el servidor lo sepa (para
 * que nadie lo devuelva dos veces).
 */
fun casosPorReportar(casos: List<DevolucionPendiente>): List<DevolucionPendiente> = casos.filter {
    (it.devueltoIso == null || it.porAvisar) && !it.reportada && !it.clientSaleId.isNullOrBlank()
}
