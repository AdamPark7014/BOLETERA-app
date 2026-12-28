package mx.boletera.mobile.ui.admin

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.AccionVenta
import mx.boletera.mobile.data.AdminOperacionApi
import mx.boletera.mobile.data.AvisosDeVenta
import mx.boletera.mobile.data.EsperaStats
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.MetaVentas
import mx.boletera.mobile.data.MotivoSinAviso
import mx.boletera.mobile.data.OperacionVenta
import mx.boletera.mobile.data.ResultadoAvisoDeVenta
import mx.boletera.mobile.data.avanceDeMeta
import mx.boletera.mobile.data.confirmacionDeAccionVenta
import mx.boletera.mobile.data.fraseDeEspera
import mx.boletera.mobile.data.leerNumeroDeMeta
import mx.boletera.mobile.data.mensajeDeAvisoDeVenta
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.CampoBT
import mx.boletera.mobile.ui.comun.ConfirmacionBT
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Ph

// ───────────────────────── M1 · Pausar la fila / cerrar la venta ─────────────────────────

/**
 * La operación de la venta en vivo: cuánta gente hay en la fila, cuántos boletos están apartados y cómo van los
 * pagos de los últimos 30 minutos. Dos decisiones, las dos con confirmación: pausar (o reanudar) la fila y cerrar
 * (o reabrir) la venta. Se vuelve a leer sola cada 15 s.
 */
@Composable
internal fun HojaOperacionDeVenta(
    ops: AdminOperacionApi,
    eventoId: String,
    eventoTitulo: String,
    alSinSesion: () -> Unit,
    onCerrar: () -> Unit,
) {
    val piel = LocalPiel.current
    val alcance = rememberCoroutineScope()
    val carga = rememberCarga("ops-$eventoId", 15_000L, alSinSesion) { ops.operacion(eventoId) }
    val accion = rememberAccionEnHoja(alSinSesion, eventoId)
    var pedida by remember { mutableStateOf<AccionVenta?>(null) }

    HojaDeGestion("Operación de venta", eventoTitulo, onCerrar) {
        CargaVista(
            carga = carga,
            alReintentar = { alcance.launch { carga.cargar(conIndicador = true) } },
            esqueleto = { Esqueleto(Modifier.fillMaxWidth().height(200.dp), androidx.compose.foundation.shape.RoundedCornerShape(16.dp)) },
        ) { o ->
            EstadoDeLaVenta(o)
            val enFila = o.enFila
            if (o.filaActiva) {
                BotonBT(
                    if (o.filaPausada) "Reanudar la fila" else "Pausar la fila",
                    { pedida = if (o.filaPausada) AccionVenta.REANUDAR_FILA else AccionVenta.PAUSAR_FILA },
                    icono = if (o.filaPausada) Ph.ArrowClockwise else Ph.Hourglass,
                    habilitado = !accion.trabajando,
                    cargando = accion.trabajando,
                )
            } else if (!o.ventaCerrada) {
                Texto("Esta venta no usa fila de espera.", tam = 14.sp, color = piel.tintaSuave)
            }
            BotonBT(
                if (o.ventaCerrada) "Reabrir la venta" else "Cerrar la venta",
                { pedida = if (o.ventaCerrada) AccionVenta.REABRIR_VENTA else AccionVenta.CERRAR_VENTA },
                estilo = if (o.ventaCerrada) EstiloBoton.Primario else EstiloBoton.Secundario,
                peligro = !o.ventaCerrada,
                icono = if (o.ventaCerrada) Ph.LockOpen else Ph.Lock,
                habilitado = !accion.trabajando,
            )
            MensajesDeAccion(accion)
            pedida?.let { a ->
                val c = confirmacionDeAccionVenta(a, eventoTitulo, enFila)
                ConfirmacionBT(
                    titulo = c.titulo,
                    mensaje = c.mensaje,
                    textoAccion = c.boton,
                    peligro = c.peligro,
                    onConfirmar = {
                        pedida = null
                        alcance.launch {
                            if (accion.correr(textoDeListoVenta(a)) { ops.aplicarAccionDeVenta(eventoId, a) }) carga.cargar()
                        }
                    },
                    onCancelar = { pedida = null },
                )
            }
        }
    }
}

private fun textoDeListoVenta(a: AccionVenta): String = when (a) {
    AccionVenta.PAUSAR_FILA -> "Fila en pausa."
    AccionVenta.REANUDAR_FILA -> "La fila sigue corriendo."
    AccionVenta.CERRAR_VENTA -> "Venta cerrada."
    AccionVenta.REABRIR_VENTA -> "Venta abierta otra vez."
}

/** Cómo está la venta ahora: un estado y tres cifras. */
@Composable
private fun EstadoDeLaVenta(o: OperacionVenta) {
    val piel = LocalPiel.current
    Carta {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
            Texto("Ahora", color = piel.tintaSuave, tam = 14.sp)
            when {
                o.ventaCerrada -> Etiquetita("Venta cerrada", piel.peligro)
                o.filaPausada -> Etiquetita("Fila en pausa", piel.aviso)
                else -> Etiquetita("Vendiendo", piel.exito)
            }
        }
        if (o.filaActiva) FilaDato("En la fila", FormatoEquipo.entero(o.enFila))
        FilaDato("Boletos apartados", FormatoEquipo.entero(o.apartados))
        Divisor()
        Texto("Últimos 30 minutos", tam = 14.sp, color = piel.tintaSuave, peso = FontWeight.SemiBold, modifier = Modifier.heightIn(min = 40.dp))
        FilaDato("Vendido", FormatoEquipo.pesos(o.ingresoUltimos30), fuerte = true)
        FilaDato("Boletos", FormatoEquipo.entero(o.boletosUltimos30))
        // Pagos aprobados solo cuando hubo pagos que decidir: «100 %» sobre cero órdenes no dice nada.
        if (o.ordenesUltimos30 > 0) {
            val pct = FormatoEquipo.porcentaje(o.pagosAprobados * 100.0)
            FilaDato("Pagos aprobados", FormatoEquipo.pctTexto(pct), colorValor = if (pct < 80) piel.peligro else piel.tinta)
        }
    }
}

// ───────────────────────── M6 · Meta de ventas ─────────────────────────

/**
 * La meta de boletos y de ingreso de un evento. Lo vacío no es meta. El avance se calcula con lo vendido del evento
 * (el mismo dato que ve el resto de la pantalla), no con un rango de fechas.
 */
@Composable
internal fun HojaMetaDeVentas(
    ops: AdminOperacionApi,
    eventoId: String,
    eventoTitulo: String,
    vendidos: Int,
    ingreso: Double,
    alSinSesion: () -> Unit,
    onCerrar: () -> Unit,
) {
    val alcance = rememberCoroutineScope()
    val carga = rememberCarga("meta-$eventoId", 0L, alSinSesion) { ops.meta(eventoId) }
    val accion = rememberAccionEnHoja(alSinSesion, eventoId)
    // Lo tecleado y sin guardar: cerrar la hoja pregunta antes de tirarlo.
    var sinGuardar by remember { mutableStateOf(false) }
    HojaDeGestion("Meta de ventas", eventoTitulo, onCerrar, conCambios = sinGuardar) {
        CargaVista(
            carga = carga,
            alReintentar = { alcance.launch { carga.cargar(conIndicador = true) } },
            esqueleto = { Esqueleto(Modifier.fillMaxWidth().height(180.dp), androidx.compose.foundation.shape.RoundedCornerShape(16.dp)) },
        ) { meta ->
            FormularioDeMeta(meta, vendidos, ingreso, accion, alCambiarSinGuardar = { sinGuardar = it }) { boletos, dinero ->
                alcance.launch {
                    if (accion.correr("Meta guardada.") { ops.fijarMeta(eventoId, boletos, dinero) }) carga.cargar()
                }
            }
        }
    }
}

@Composable
private fun FormularioDeMeta(
    meta: MetaVentas,
    vendidos: Int,
    ingreso: Double,
    accion: AccionEnHoja,
    alCambiarSinGuardar: (Boolean) -> Unit,
    guardar: (Int?, Double?) -> Unit,
) {
    val piel = LocalPiel.current
    val boletosGuardado = meta.boletos?.toString().orEmpty()
    val dineroGuardado = meta.ingreso?.let { if (it % 1.0 == 0.0) it.toLong().toString() else it.toString() }.orEmpty()
    var boletos by remember(meta) { mutableStateOf(boletosGuardado) }
    var dinero by remember(meta) { mutableStateOf(dineroGuardado) }
    val sinGuardar = boletos != boletosGuardado || dinero != dineroGuardado
    SideEffect { alCambiarSinGuardar(sinGuardar) }
    val boletosLeido = leerNumeroDeMeta(boletos)
    val dineroLeido = leerNumeroDeMeta(dinero)

    if (meta.hayMeta) {
        Carta {
            meta.boletos?.let { objetivo ->
                AvanceDeMeta("Boletos", "${FormatoEquipo.entero(vendidos)} de ${FormatoEquipo.entero(objetivo)}", avanceDeMeta(vendidos.toDouble(), objetivo.toDouble()))
            }
            if (meta.boletos != null && meta.ingreso != null) Spacer(Modifier.height(Esp.S))
            meta.ingreso?.let { objetivo ->
                AvanceDeMeta("Ingreso", "${FormatoEquipo.pesos(ingreso)} de ${FormatoEquipo.pesos(objetivo)}", avanceDeMeta(ingreso, objetivo))
            }
        }
    } else {
        Texto("Todavía no hay meta. Fija una para ver cuánto falta.", color = piel.tintaSuave)
    }
    CampoBT(
        valor = boletos,
        onCambio = { boletos = it },
        etiqueta = "Meta de boletos",
        error = boletosLeido.exceptionOrNull()?.message,
        ayuda = "Déjalo vacío si no quieres meta de boletos.",
        teclado = KeyboardOptions(keyboardType = KeyboardType.Number),
        relleno = false,
    )
    CampoBT(
        valor = dinero,
        onCambio = { dinero = it },
        etiqueta = "Meta de ingreso (pesos)",
        error = dineroLeido.exceptionOrNull()?.message,
        ayuda = "Déjalo vacío si no quieres meta de ingreso.",
        teclado = KeyboardOptions(keyboardType = KeyboardType.Number),
        relleno = false,
    )
    MensajesDeAccion(accion)
    BotonBT(
        "Guardar meta",
        { guardar(boletosLeido.getOrNull()?.toInt(), dineroLeido.getOrNull()) },
        habilitado = boletosLeido.isSuccess && dineroLeido.isSuccess && !accion.trabajando,
        cargando = accion.trabajando,
    )
}

@Composable
private fun AvanceDeMeta(etiqueta: String, texto: String, avance: Float?) {
    val piel = LocalPiel.current
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
        Texto(etiqueta, color = piel.tintaSuave, tam = 14.sp)
        Texto(avance?.let { FormatoEquipo.pctTexto(Math.round(it * 100f)) } ?: "", tam = 14.sp, peso = FontWeight.SemiBold, tabular = true)
    }
    Spacer(Modifier.height(Esp.Mini))
    BarraAvance(avance ?: 0f, mx.boletera.mobile.ui.v4.v4AcentoDelModulo())
    Spacer(Modifier.height(Esp.Mini))
    Texto(texto, tam = 14.sp, color = piel.tintaSuave, tabular = true)
}

// ───────────────────────── M11 · Lista de espera ─────────────────────────

/**
 * La lista de espera del evento (quien quiso boletos cuando ya no había): cuántos esperan, a cuántos ya se avisó y
 * cuántos compraron. «Avisar a la siguiente persona» le manda su oferta a UNA persona y pide confirmación.
 */
@Composable
internal fun HojaListaDeEspera(
    ops: AdminOperacionApi,
    eventoId: String,
    eventoTitulo: String,
    alSinSesion: () -> Unit,
    onCerrar: () -> Unit,
) {
    val piel = LocalPiel.current
    val alcance = rememberCoroutineScope()
    val carga = rememberCarga("espera-$eventoId", 0L, alSinSesion) { ops.espera(eventoId) }
    val accion = rememberAccionEnHoja(alSinSesion, eventoId)
    var confirmando by remember { mutableStateOf(false) }
    HojaDeGestion("Lista de espera", eventoTitulo, onCerrar) {
        CargaVista(
            carga = carga,
            alReintentar = { alcance.launch { carga.cargar(conIndicador = true) } },
            esqueleto = { Esqueleto(Modifier.fillMaxWidth().height(160.dp), androidx.compose.foundation.shape.RoundedCornerShape(16.dp)) },
        ) { s: EsperaStats ->
            if (s.total == 0) {
                Texto("Nadie está en la lista de espera de este evento.", color = piel.tintaSuave)
            } else {
                Carta {
                    FilaDato("Esperando", FormatoEquipo.entero(s.esperando), fuerte = true)
                    FilaDato("Ya avisados", FormatoEquipo.entero(s.avisados))
                    FilaDato("Compraron", FormatoEquipo.entero(s.compraron))
                }
            }
            MensajesDeAccion(accion)
            if (s.esperando > 0) {
                BotonBT(
                    "Avisar a la siguiente persona",
                    { confirmando = true },
                    icono = Ph.PaperPlaneTilt,
                    habilitado = !accion.trabajando,
                    cargando = accion.trabajando,
                )
            }
            if (confirmando) {
                ConfirmacionBT(
                    titulo = "¿Avisar a la siguiente persona?",
                    mensaje = "Se le manda su oferta para comprar «$eventoTitulo». Solo a una persona, la primera de la lista; no se puede deshacer.",
                    textoAccion = "Sí, avisar",
                    onConfirmar = {
                        confirmando = false
                        alcance.launch {
                            var avisados = 0
                            val bien = accion.correr(null) { avisados = ops.avisarEspera(eventoId) }
                            if (bien) {
                                accion.aviso = if (avisados > 0) "Avisamos a $avisados ${if (avisados == 1) "persona" else "personas"}." else "No había a quién avisar."
                                carga.cargar()
                            }
                        }
                    },
                    onCancelar = { confirmando = false },
                )
            }
        }
    }
}

// ───────────────────────── Ola 4 · «Avísame cuando abra la venta» ─────────────────────────

/**
 * Las personas que pidieron que les avisen cuando abra la venta. «Ver a cuántos llegaría» es una vista previa que no
 * manda nada. «Avisar ahora» solo está disponible con el envío de correos encendido; si está apagado la hoja lo dice
 * con todas sus letras en vez de dejar un botón que no hace nada.
 */
@Composable
internal fun HojaAvisosDeVenta(
    ops: AdminOperacionApi,
    eventoId: String,
    eventoTitulo: String,
    alSinSesion: () -> Unit,
    onCerrar: () -> Unit,
) {
    val piel = LocalPiel.current
    val alcance = rememberCoroutineScope()
    val carga = rememberCarga("avisos-hoja-$eventoId", 0L, alSinSesion) { ops.avisosDeVenta(eventoId) }
    val accion = rememberAccionEnHoja(alSinSesion, eventoId)
    var resultado by remember { mutableStateOf<ResultadoAvisoDeVenta?>(null) }
    var confirmando by remember { mutableStateOf(false) }

    suspend fun pedir(enviar: Boolean) {
        var r: ResultadoAvisoDeVenta? = null
        if (accion.correr(null) { r = ops.avisarDeVenta(eventoId, enviar) }) {
            resultado = r
            if (r?.enviado == true) carga.cargar()
        }
    }

    HojaDeGestion("Avísame cuando abra", eventoTitulo, onCerrar) {
        CargaVista(
            carga = carga,
            alReintentar = { alcance.launch { carga.cargar(conIndicador = true) } },
            esqueleto = { Esqueleto(Modifier.fillMaxWidth().height(120.dp), androidx.compose.foundation.shape.RoundedCornerShape(16.dp)) },
        ) { a: AvisosDeVenta ->
            Carta {
                Texto(fraseDeEspera(a.esperan) ?: "Nadie ha pedido que le avisen.", peso = FontWeight.SemiBold)
                Texto(
                    "Son personas que tocaron «Avísame» en el evento antes de que abriera la venta. Cada una recibe un solo aviso.",
                    tam = 14.sp,
                    color = piel.tintaSuave,
                )
            }
            if (!a.envioActivo) {
                AvisoAmbar("El envío de correos está apagado: el aviso no sale todavía. Puedes ver a cuántos llegaría.")
            }
            resultado?.let { r ->
                Texto(
                    mensajeDeAvisoDeVenta(r),
                    color = if (r.enviado) piel.exito else if (r.motivo == MotivoSinAviso.VISTA_PREVIA) piel.tinta else piel.aviso,
                    peso = FontWeight.SemiBold,
                )
            }
            MensajesDeAccion(accion)
            if (a.esperan > 0) {
                if (a.envioActivo) {
                    BotonBT(
                        "Avisar ahora",
                        { confirmando = true },
                        icono = Ph.BellRinging,
                        habilitado = !accion.trabajando,
                        cargando = accion.trabajando,
                    )
                }
                BotonBT(
                    "Ver a cuántos llegaría",
                    { alcance.launch { pedir(false) } },
                    estilo = if (a.envioActivo) EstiloBoton.Secundario else EstiloBoton.Primario,
                    icono = Ph.Eye,
                    habilitado = !accion.trabajando,
                    cargando = accion.trabajando && !a.envioActivo,
                )
            }
            if (confirmando) {
                ConfirmacionBT(
                    titulo = "¿Avisar a ${FormatoEquipo.entero(a.esperan)} ${if (a.esperan == 1) "persona" else "personas"}?",
                    mensaje = "Reciben un correo que dice que ya abrió la venta de «$eventoTitulo». Solo sale si la venta ya está abierta, y no se puede deshacer.",
                    textoAccion = "Sí, avisar ahora",
                    onConfirmar = {
                        confirmando = false
                        alcance.launch { pedir(true) }
                    },
                    onCancelar = { confirmando = false },
                )
            }
        }
    }
}
