package mx.boletera.mobile.ui.admin

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.AdminApi
import mx.boletera.mobile.data.AdminNegocioApi
import mx.boletera.mobile.data.ErrorEquipo
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.OrdenAdmin
import mx.boletera.mobile.data.ReembolsoAdmin
import mx.boletera.mobile.data.clasificarError
import mx.boletera.mobile.data.confirmaElMonto
import mx.boletera.mobile.data.etiquetaDeEstadoDeReembolso
import mx.boletera.mobile.data.puedeCompletarReembolso
import mx.boletera.mobile.data.puedeVerOrdenes
import mx.boletera.mobile.data.textoDeEspera
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.CampoBT
import mx.boletera.mobile.ui.comun.ConfirmacionBT
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Radio
import mx.boletera.mobile.ui.v4.V4Dim

/** Lo que se ve en la cola de reembolsos. `estado` es el filtro que se manda al API (null = todos). */
internal enum class FiltroDeReembolsos(val etiqueta: String, val estado: String?) {
    POR_CERRAR("Por cerrar", "PENDING"),
    COMPLETADOS("Completados", "COMPLETED"),
    TODOS("Todos", null),
}

/** La cola de reembolsos: lee de a 50 y pide más cuando se llega al final del filtro. */
@Stable
internal class ListaDeReembolsos(private val negocio: AdminNegocioApi, private val alSinSesion: () -> Unit, private val organizacionId: String? = null) {
    var estado: EstadoCarga<List<ReembolsoAdmin>> by mutableStateOf(EstadoCarga.Cargando)
        private set
    var hayMas by mutableStateOf(false)
        private set
    var cargandoMas by mutableStateOf(false)
        private set
    var falloMas by mutableStateOf(false)
        private set
    var refrescando by mutableStateOf(false)
        private set

    private var siguiente: String? = null
    private var generacion = 0

    suspend fun cargar(filtro: FiltroDeReembolsos, conIndicador: Boolean = false) {
        val mia = ++generacion
        if (conIndicador) refrescando = true
        val previo = estado
        if (previo is EstadoCarga.Fallo) estado = EstadoCarga.Cargando
        try {
            val pagina = negocio.reembolsos(filtro.estado, null, organizacionId = organizacionId)
            if (mia != generacion) return
            siguiente = pagina.siguiente
            hayMas = pagina.hayMas
            falloMas = false
            estado = EstadoCarga.Listo(pagina.reembolsos, System.currentTimeMillis())
        } catch (e: CancellationException) {
            throw e
        } catch (e: Throwable) {
            if (mia != generacion) return
            val error = clasificarError(e)
            if (error is ErrorEquipo.SinSesion) alSinSesion()
            estado = if (previo is EstadoCarga.Listo<List<ReembolsoAdmin>>) previo.copy(aviso = error) else EstadoCarga.Fallo(error)
        } finally {
            if (mia == generacion) refrescando = false
        }
    }

    suspend fun masResultados(filtro: FiltroDeReembolsos) {
        val actual = estado as? EstadoCarga.Listo<List<ReembolsoAdmin>> ?: return
        val cursor = siguiente ?: return
        if (cargandoMas) return
        val mia = generacion
        cargandoMas = true
        falloMas = false
        try {
            val pagina = negocio.reembolsos(filtro.estado, cursor, organizacionId = organizacionId)
            if (mia != generacion) return
            val ids = actual.dato.map { it.id }.toSet()
            siguiente = pagina.siguiente
            hayMas = pagina.hayMas
            estado = actual.copy(dato = actual.dato + pagina.reembolsos.filter { it.id !in ids })
        } catch (e: CancellationException) {
            throw e
        } catch (e: Throwable) {
            val error = clasificarError(e)
            if (error is ErrorEquipo.SinSesion) alSinSesion()
            falloMas = true
        } finally {
            cargandoMas = false
        }
    }
}

/**
 * Reembolsos (sección de Órdenes): la cola con lo que falta por cerrar arriba. Tocar uno abre su detalle; ahí se ve la orden y,
 * cuando el dinero ya salió del portal de pagos, se marca como completado. Solo para quien el API deja (Admin, SUPER_ADMIN y Finanzas).
 */
@Composable
internal fun ReembolsosPantalla(
    negocio: AdminNegocioApi,
    admin: AdminApi,
    rol: String?,
    alSinSesion: () -> Unit,
    /** Solo la plataforma (SUPER_ADMIN): sin acotar vería los reembolsos de todas las organizaciones mezclados. */
    organizacionId: String? = null,
    cabecera: @Composable () -> Unit,
) {
    val piel = LocalPiel.current
    val alcance = rememberCoroutineScope()
    var filtro by rememberSaveable { mutableStateOf(FiltroDeReembolsos.POR_CERRAR) }
    val lista = remember(negocio, organizacionId) { ListaDeReembolsos(negocio, alSinSesion, organizacionId) }
    var abierto by remember { mutableStateOf<ReembolsoAdmin?>(null) }
    var ordenAbierta by remember { mutableStateOf<OrdenAdmin?>(null) }
    androidx.compose.runtime.LaunchedEffect(filtro) { lista.cargar(filtro) }
    val filas = (lista.estado as? EstadoCarga.Listo)?.dato.orEmpty()
    val estadoLista = androidx.compose.foundation.lazy.rememberLazyListState()

    PullTodo(refrescando = lista.refrescando, alJalar = { alcance.launch { lista.cargar(filtro, conIndicador = true) } }, modifier = Modifier.fillMaxSize()) {
        LazyColumn(
            state = estadoLista,
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = V4Dim.Pad, end = V4Dim.Pad, bottom = Esp.L),
            verticalArrangement = Arrangement.spacedBy(Esp.S),
        ) {
            item(key = "cabecera") {
                Column(verticalArrangement = Arrangement.spacedBy(Esp.S)) {
                    cabecera()
                    FilaDeChips {
                        FiltroDeReembolsos.entries.forEach { f -> ChipFiltro(f.etiqueta, activo = f == filtro, onClick = { filtro = f }) }
                    }
                }
            }
            when (val e = lista.estado) {
                EstadoCarga.Cargando -> items(4, key = { "esq$it" }) { Esqueleto(Modifier.fillMaxWidth().height(96.dp), RoundedCornerShape(Radio.Tarjeta)) }
                is EstadoCarga.Fallo -> item(key = "fallo") { EstadoError(e.error, { alcance.launch { lista.cargar(filtro) } }) }
                is EstadoCarga.Listo -> {
                    e.aviso?.let { aviso -> item(key = "aviso") { AvisoDeActualizacion(aviso, e.actualizadoMs) } }
                    if (filas.isEmpty()) {
                        item(key = "vacio") {
                            EstadoVacio(
                                icono = Icons.Outlined.CheckCircle,
                                titulo = if (filtro == FiltroDeReembolsos.POR_CERRAR) "Nada por cerrar" else "Sin reembolsos",
                                frase = if (filtro == FiltroDeReembolsos.POR_CERRAR) "Todos los reembolsos pedidos ya están cerrados." else "Cuando se pida un reembolso aparecerá aquí.",
                                color = piel.exito,
                            )
                        }
                    }
                    items(filas, key = { it.id }) { r -> FilaDeReembolso(r) { abierto = r } }
                    if (lista.hayMas) {
                        item(key = "mas") {
                            BotonBT(
                                if (lista.falloMas) "No se pudo cargar. Reintentar" else "Ver más",
                                { alcance.launch { lista.masResultados(filtro) } },
                                estilo = EstiloBoton.Secundario,
                                cargando = lista.cargandoMas,
                            )
                        }
                    }
                }
            }
        }
    }
    // Una hoja a la vez: la orden toma el lugar del reembolso (no se apila encima) y al cerrarla se vuelve a él.
    val ordenDelReembolso = ordenAbierta
    if (ordenDelReembolso == null) abierto?.let { r ->
        HojaDeReembolsoAbierto(
            r = r,
            negocio = negocio,
            rol = rol,
            alSinSesion = alSinSesion,
            onVerOrden = {
                ordenAbierta = OrdenAdmin(
                    id = r.ordenId, folio = r.folio, estado = r.estadoDeOrden, canal = null, comprador = r.comprador, correo = r.correo,
                    creada = null, eventoId = null, evento = r.evento, boletos = 0, total = r.totalDeOrden, reembolsos = 1,
                )
            },
            alCambiar = { alcance.launch { lista.cargar(filtro) } },
            onCerrar = { abierto = null },
        )
    }
    if (ordenDelReembolso != null) {
        DetalleOrden(
            orden = ordenDelReembolso,
            admin = admin,
            rol = rol,
            alSinSesion = alSinSesion,
            alCambiar = { alcance.launch { lista.cargar(filtro) } },
            onCerrar = { ordenAbierta = null },
        )
    }
}

@Composable
internal fun colorDeEstadoDeReembolso(estado: String): Color {
    val piel = LocalPiel.current
    return when (estado) {
        "COMPLETED" -> piel.exito
        "PENDING" -> piel.aviso
        "FAILED", "DISPUTED" -> piel.peligro
        else -> piel.tintaSuave
    }
}

@Composable
private fun FilaDeReembolso(r: ReembolsoAdmin, onClick: () -> Unit) {
    val piel = LocalPiel.current
    Carta(Modifier.clickable(role = Role.Button, onClick = onClick)) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.Top) {
            Column(Modifier.weight(1f).padding(end = Esp.S)) {
                Texto(r.titulo, peso = FontWeight.SemiBold, maxLineas = 2)
                Texto("${r.folio} · ${r.evento}".trim(' ', '·'), tam = 14.sp, color = piel.tintaSuave, maxLineas = 2)
            }
            Cifra(FormatoEquipo.pesos(r.importe, 2), 20.sp, piel.tinta)
        }
        Row(Modifier.fillMaxWidth().padding(top = Esp.S), horizontalArrangement = Arrangement.spacedBy(Esp.S), verticalAlignment = Alignment.CenterVertically) {
            Etiquetita(etiquetaDeEstadoDeReembolso(r.estado), colorDeEstadoDeReembolso(r.estado))
            if (r.parcial) Etiquetita("Parcial", piel.tintaSuave)
            val espera = if (r.abierto) textoDeEspera(r.horasPendiente) else FormatoEquipo.fechaHora24(r.procesado ?: r.solicitado).ifBlank { null }
            if (espera != null) Texto(espera, tam = 12.sp, color = piel.tintaSuave, maxLineas = 1)
        }
    }
}

/** El detalle de un reembolso; si está pendiente y el rol puede, también se marca como completado. */
@Composable
private fun HojaDeReembolsoAbierto(
    r: ReembolsoAdmin,
    negocio: AdminNegocioApi,
    rol: String?,
    alSinSesion: () -> Unit,
    onVerOrden: () -> Unit,
    alCambiar: () -> Unit,
    onCerrar: () -> Unit,
) {
    val piel = LocalPiel.current
    val alcance = rememberCoroutineScope()
    val accion = rememberAccionEnHoja(alSinSesion, r.id)
    var cerrando by remember(r.id) { mutableStateOf(false) }
    var referencia by remember(r.id) { mutableStateOf("") }
    var escrito by remember(r.id) { mutableStateOf("") }
    var cerrado by remember(r.id) { mutableStateOf(false) }
    val puedeCompletar = puedeCompletarReembolso(rol, r.estado) && !cerrado

    HojaDeGestion(
        titulo = FormatoEquipo.pesos(r.importe, 2),
        subtitulo = "Reembolso de la orden ${r.folio}",
        onCerrar = onCerrar,
        fija = {
            if (puedeCompletar) {
                BotonBT("Marcar como completado", { escrito = ""; cerrando = true }, cargando = accion.trabajando, habilitado = !accion.trabajando)
            }
        },
    ) {
        Carta {
            Row(Modifier.fillMaxWidth().padding(bottom = Esp.S), verticalAlignment = Alignment.CenterVertically) {
                Etiquetita(if (cerrado) "Completado" else etiquetaDeEstadoDeReembolso(r.estado), colorDeEstadoDeReembolso(if (cerrado) "COMPLETED" else r.estado))
            }
            FilaDato("Comprador", r.titulo)
            r.correo?.let { FilaDato("Correo", it) }
            if (r.evento.isNotBlank()) FilaDato("Evento", r.evento)
            FilaDato("Motivo", r.etiquetaDeMotivo)
            FilaDato("Pedido", FormatoEquipo.fechaHora24(r.solicitado).ifBlank { "Sin dato" })
            if (!r.procesado.isNullOrBlank()) FilaDato("Cerrado", FormatoEquipo.fechaHora24(r.procesado))
            if (r.abierto) textoDeEspera(r.horasPendiente)?.let { FilaDato("Pendiente", it, colorValor = piel.aviso) }
        }
        Carta {
            FilaDato("Total de la orden", FormatoEquipo.pesos(r.totalDeOrden, 2))
            r.cobrado?.let { FilaDato("Cobrado", FormatoEquipo.pesos(it, 2)) }
            FilaDato("Este reembolso", FormatoEquipo.pesos(r.importe, 2), fuerte = true)
            r.pasarela?.let { FilaDato("Pasarela", it) }
            r.referenciaDePasarela?.let { FilaDato("Referencia del cobro", it) }
        }
        r.notas?.let {
            Carta {
                Texto("Notas", tam = 14.sp, color = piel.tintaSuave, peso = FontWeight.SemiBold)
                Texto(it)
            }
        }
        if (puedeCompletar) {
            Texto(
                "Hazlo solo cuando el dinero ya salió del portal de pagos. Si el reembolso es total, los boletos de la orden vuelven a estar disponibles.",
                tam = 14.sp,
                color = piel.tintaSuave,
            )
        }
        // Finanzas puede reembolsar pero el API no le abre el detalle de la orden (403): ahí el botón no se ofrece.
        if (puedeVerOrdenes(rol)) BotonBT("Ver la orden", onVerOrden, estilo = EstiloBoton.Secundario)
        MensajesDeAccion(accion)
    }

    if (cerrando) {
        ConfirmacionBT(
            titulo = "¿Ya devolviste ${FormatoEquipo.pesos(r.importe, 2)}?",
            mensaje = "Orden ${r.folio} de ${r.titulo}. Al marcarlo completado el comprador recibe el aviso y no se puede deshacer. Escribe el importe para confirmar.",
            textoAccion = "Sí, ya se devolvió",
            peligro = true,
            accionHabilitada = confirmaElMonto(escrito, r.importe),
            onConfirmar = {
                cerrando = false
                alcance.launch {
                    var yaEstaba = false
                    val bien = accion.correr(null) { yaEstaba = negocio.completarReembolso(r.id, referencia) }
                    if (bien) {
                        accion.aviso = if (yaEstaba) "Otra persona ya lo había marcado como completado." else "Reembolso marcado como completado."
                        cerrado = true
                        alCambiar()
                    }
                }
            },
            onCancelar = { cerrando = false },
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(Esp.S)) {
                CampoBT(
                    valor = referencia,
                    onCambio = { referencia = it.take(60) },
                    etiqueta = "Referencia del portal (opcional)",
                )
                CampoBT(
                    valor = escrito,
                    onCambio = { escrito = it.take(14) },
                    etiqueta = "Escribe ${FormatoEquipo.pesos(r.importe, 2)}",
                    teclado = androidx.compose.foundation.text.KeyboardOptions(keyboardType = androidx.compose.ui.text.input.KeyboardType.Decimal),
                    error = if (escrito.isNotBlank() && !confirmaElMonto(escrito, r.importe)) "No es el importe" else null,
                )
            }
        }
    }
}
