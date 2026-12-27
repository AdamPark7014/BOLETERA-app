package mx.boletera.mobile.ui.v4

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.AdminEventosApi
import mx.boletera.mobile.data.AdminFechaZona
import mx.boletera.mobile.data.EstadoDeFecha
import mx.boletera.mobile.data.EventoEditable
import mx.boletera.mobile.data.FechaDeSerie
import mx.boletera.mobile.data.FechaLocal
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.SerieDeFechas
import mx.boletera.mobile.data.TonoDeFecha
import mx.boletera.mobile.data.conInicio
import mx.boletera.mobile.data.cuerpoDeFecha
import mx.boletera.mobile.data.cuerpoDeFechasNuevas
import mx.boletera.mobile.data.cuerpoDeReprogramar
import mx.boletera.mobile.data.esChoqueDeRecinto
import mx.boletera.mobile.data.esReprogramar
import mx.boletera.mobile.data.faltasDeFecha
import mx.boletera.mobile.data.faltasDeFechasNuevas
import mx.boletera.mobile.data.fechaParaEditar
import mx.boletera.mobile.data.fechaSugerida
import mx.boletera.mobile.ui.admin.EstadoCarga
import mx.boletera.mobile.ui.admin.HojaDeGestion
import mx.boletera.mobile.ui.admin.MensajesDeAccion
import mx.boletera.mobile.ui.admin.PullTodo
import mx.boletera.mobile.ui.admin.eventos.CampoDeFecha
import mx.boletera.mobile.ui.admin.eventos.CampoDeTextoLargo
import mx.boletera.mobile.ui.admin.eventos.FilaConInterruptor
import mx.boletera.mobile.ui.admin.eventos.SeccionDeEdicion
import mx.boletera.mobile.ui.admin.rememberAccionEnHoja
import mx.boletera.mobile.ui.admin.rememberCarga
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.ConfirmacionBT
import mx.boletera.mobile.ui.comun.DatosFila
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.Ph
import org.json.JSONObject

/*
 * «Fechas»: todas las fechas de un mismo evento con lo vendido de cada una, agregar más, mover la hora, reprogramar avisando a quien ya
 * compró, separar una o cancelarla. Las reglas viven en `data/FechasDeEvento.kt`.
 */

private fun tonoDeFecha(e: EstadoDeFecha): V4Tono = when (e.tono) {
    TonoDeFecha.BIEN -> V4Tono.Ok
    TonoDeFecha.AVISO -> V4Tono.Atencion
    TonoDeFecha.MAL -> V4Tono.Error
    TonoDeFecha.NEUTRO -> V4Tono.Neutro
}

/** Un evento que todavía no tiene serie se lee con `serie = null`: es de una sola fecha. */
private data class FechasLeidas(val serie: SerieDeFechas?)

@Composable
internal fun V4FechasPantalla(
    api: AdminEventosApi,
    ev: EventoEditable,
    alSinSesion: () -> Unit,
    onVolver: () -> Unit,
    /** Algo cambió en las fechas: quien está atrás vuelve a leer el evento y la lista. */
    alCambiar: () -> Unit,
    /** Se quitó justo el evento que se estaba editando: ya no hay a dónde regresar. */
    alQuitarEsteEvento: () -> Unit,
    /** Abre otra fecha en «Editar evento», directo en una sección si se pide. */
    onEditarFecha: (String, SeccionDeEdicion?) -> Unit,
) {
    val alcance = rememberCoroutineScope()
    var serieId by rememberSaveable(ev.id) { mutableStateOf(ev.serieId) }
    val fechas = rememberCarga("fechas-${ev.id}-$serieId", 0L, alSinSesion) { FechasLeidas(serieId?.let { api.serie(it) }) }
    var agregando by rememberSaveable { mutableStateOf(false) }
    var abierta by remember { mutableStateOf<FechaDeSerie?>(null) }
    var aviso by remember { mutableStateOf<String?>(null) }
    val serie = (fechas.estado as? EstadoCarga.Listo)?.dato?.serie
    BackHandler(onBack = onVolver)

    val hecho: (String) -> Unit = { texto ->
        aviso = texto
        abierta = null
        agregando = false
        alcance.launch { fechas.cargar() }
        alCambiar()
    }

    V4Tema(columna = false) {
        val c = LocalV4.current
        Column(Modifier.fillMaxSize()) {
            Box(
                Modifier.fillMaxWidth().padding(horizontal = V4Dim.Pad, vertical = 8.dp).heightIn(min = 48.dp),
                contentAlignment = Alignment.Center,
            ) {
                V4BotonIcono(V4Gl.CaretLeft, "Volver", onVolver, Modifier.align(Alignment.CenterStart), tam = 48.dp)
                Text(
                    "Fechas", color = c.tx, style = V4Letra.Section, maxLines = 1, textAlign = TextAlign.Center,
                    modifier = Modifier.padding(horizontal = 56.dp).semantics { heading() },
                )
            }
            PullTodo(
                refrescando = fechas.refrescando,
                alJalar = { alcance.launch { fechas.cargar(conIndicador = true) } },
                modifier = Modifier.weight(1f).fillMaxWidth(),
            ) {
                Column(
                    Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = V4Dim.Pad).padding(top = 8.dp, bottom = 24.dp),
                    verticalArrangement = Arrangement.spacedBy(16.dp),
                ) {
                    aviso?.let {
                        Text(
                            it, color = c.ok, style = V4Letra.Label,
                            modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(V4Dim.RSm)).background(c.okBg)
                                .padding(horizontal = 14.dp, vertical = 12.dp).semantics { liveRegion = LiveRegionMode.Polite },
                        )
                    }
                    when (val e = fechas.estado) {
                        EstadoCarga.Cargando -> {
                            V4Esqueleto(Modifier.fillMaxWidth().height(112.dp), V4Dim.RXl)
                            repeat(3) { V4Esqueleto(Modifier.fillMaxWidth().height(96.dp), V4Dim.RLg) }
                        }
                        is EstadoCarga.Fallo -> V4ErrorAdmin(e.error, onReintentar = { alcance.launch { fechas.cargar() } })
                        is EstadoCarga.Listo -> {
                            e.aviso?.let { V4AvisoDeActualizacion(it, e.actualizadoMs) }
                            val s = e.dato.serie
                            if (s == null || s.fechas.isEmpty()) {
                                V4Estado(
                                    V4Gl.CalendarPlusFill, "Una sola fecha",
                                    "${ev.titulo} · ${FechaLocal.etiqueta(ev.inicioLocal).ifBlank { "Sin fecha" }}",
                                    modulo = "agregar_calendario",
                                )
                            } else {
                                ListaDeFechas(s) { f -> aviso = null; abierta = f }
                            }
                        }
                    }
                }
            }
            if (fechas.estado is EstadoCarga.Listo) {
                Box(
                    Modifier.fillMaxWidth().navigationBarsPadding().padding(horizontal = V4Dim.Pad).padding(top = 8.dp, bottom = 12.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    V4Boton("Agregar fechas", { aviso = null; agregando = true }, Modifier.widthIn(max = 480.dp), icono = V4Gl.CalendarPlus)
                }
            }
        }
    }

    if (agregando) {
        HojaAgregarFechas(
            api = api,
            ev = ev,
            serieId = serieId,
            copia = serie?.paraCopiar,
            alSinSesion = alSinSesion,
            alCrearSerie = { serieId = it },
            alAgregar = { n -> hecho(if (n == 1) "Fecha agregada en borrador." else "$n fechas agregadas en borrador.") },
            onCerrar = { agregando = false },
        )
    }
    val f = abierta
    if (f != null && serie != null) {
        HojaDeUnaFecha(
            api = api,
            serieId = serie.id,
            fecha = f,
            esLaUnica = serie.fechas.size == 1,
            alSinSesion = alSinSesion,
            alTerminar = hecho,
            alSeparar = { hecho("Fecha separada."); if (f.id == ev.id) serieId = null },
            alQuitar = { if (f.id == ev.id) alQuitarEsteEvento() else hecho("Borrador quitado.") },
            onEditarTodo = { seccion -> abierta = null; onEditarFecha(f.id, seccion) },
            onCerrar = { abierta = null },
        )
    }
}

// ───────────────────────── La lista ─────────────────────────

@Composable
private fun ListaDeFechas(s: SerieDeFechas, onAbrir: (FechaDeSerie) -> Unit) {
    val ahora = System.currentTimeMillis()
    val porVenir = s.porVenir(ahora)
    val anteriores = s.anteriores(ahora)
    ResumenDeFechas(s)
    BoxWithConstraints(Modifier.fillMaxWidth()) {
        val columnas = if (maxWidth >= 680.dp) 2 else 1
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            if (porVenir.isNotEmpty()) Rejilla(porVenir, columnas, ahora, onAbrir)
            if (anteriores.isNotEmpty()) {
                V4SeccionConCuenta("Anteriores", null, Modifier.padding(top = 8.dp))
                Rejilla(anteriores, columnas, ahora, onAbrir)
            }
        }
    }
}

@Composable
private fun Rejilla(fechas: List<FechaDeSerie>, columnas: Int, ahoraMs: Long, onAbrir: (FechaDeSerie) -> Unit) {
    fechas.chunked(columnas).forEach { fila ->
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            fila.forEach { f -> TarjetaDeFecha(f, ahoraMs, Modifier.weight(1f)) { onAbrir(f) } }
            repeat(columnas - fila.size) { Box(Modifier.weight(1f)) }
        }
    }
}

/** Lo vendido en todas las fechas vivas. Siempre negra, como las demás tarjetas de cifra del equipo. */
@Composable
private fun ResumenDeFechas(s: SerieDeFechas) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(V4Dim.RXl)
    val claro = Color.White
    Column(
        Modifier.fillMaxWidth().clip(forma).background(if (c.oscuro) c.bg2 else V4Negro).padding(20.dp)
            .semantics(mergeDescendants = true) {},
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Text(
            if (s.cuantas == 1) "Boletos vendidos en 1 fecha" else "Boletos vendidos en ${FormatoEquipo.entero(s.cuantas)} fechas",
            color = claro.copy(alpha = 0.72f), style = V4Letra.Body,
        )
        Text(FormatoEquipo.entero(s.vendidos), color = V4Oro.C300, style = V4Letra.FigXl, maxLines = 1)
        Text(
            "de ${FormatoEquipo.entero(s.aforo)} · ${FormatoEquipo.pctSuave(s.vendidos, s.aforo)}",
            color = claro.copy(alpha = 0.72f), style = V4Letra.Body.copy(fontFeatureSettings = "tnum"),
        )
    }
}

@Composable
private fun TarjetaDeFecha(f: FechaDeSerie, ahoraMs: Long, modifier: Modifier, onClick: () -> Unit) {
    val c = LocalV4.current
    val estado = f.estadoVisible(ahoraMs)
    val m = FechaLocal.partes(f.inicioLocal)
    // «sáb 27 feb»: de aquí salen el día y el mes del bloque de la izquierda.
    val piezas = FechaLocal.etiquetaDelDia(f.inicioLocal).split(" ")
    V4Tarjeta(modifier, onClick = onClick, etiquetaDeToque = "Abrir la fecha", relleno = PaddingValues(16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Column(
                Modifier.widthIn(min = 56.dp).clip(RoundedCornerShape(V4Dim.RSm)).background(c.bg2).padding(horizontal = 8.dp, vertical = 8.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text(m?.dia?.toString() ?: "–", color = c.tx, style = V4Letra.FigM, maxLines = 1)
                Text(piezas.getOrNull(2).orEmpty(), color = c.tx2, style = V4Letra.Meta, maxLines = 1)
            }
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(
                    listOf(piezas.firstOrNull().orEmpty().replaceFirstChar { it.uppercase() }, FechaLocal.etiquetaDeLaHora(f.inicioLocal))
                        .filter { it.isNotBlank() }.joinToString(" · ").ifBlank { "Sin fecha" },
                    color = c.tx, style = V4Letra.Strong.copy(fontFeatureSettings = "tnum"), maxLines = 1, overflow = TextOverflow.Ellipsis,
                )
                Text(
                    if (f.vendidos > 0) "${FormatoEquipo.entero(f.vendidos)} de ${FormatoEquipo.entero(f.aforo)}" else "${FormatoEquipo.entero(f.aforo)} lugares",
                    color = c.tx2, style = V4Letra.Meta.copy(fontFeatureSettings = "tnum"),
                )
                AdminFechaZona.notaDeIso(f.zonaHoraria, f.inicioIso)?.let { Text(it, color = c.tx3, style = V4Letra.Meta) }
            }
            Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(6.dp)) {
                V4Insignia(estado.texto, tonoDeFecha(estado))
                if (f.reprogramada && !f.cancelada) V4Insignia("Reprogramada", V4Tono.Atencion)
            }
        }
        if (f.vendidos > 0 && !f.cancelada) {
            Box(Modifier.padding(top = 12.dp).fillMaxWidth().height(6.dp).clip(RoundedCornerShape(50)).background(c.bg2)) {
                Box(
                    Modifier.fillMaxHeight().fillMaxWidth((f.vendidos.toFloat() / f.aforo.coerceAtLeast(1)).coerceIn(0.01f, 1f))
                        .clip(RoundedCornerShape(50)).background(c.ok),
                )
            }
        }
    }
}

// ───────────────────────── Agregar ─────────────────────────

@Composable
private fun HojaAgregarFechas(
    api: AdminEventosApi,
    ev: EventoEditable,
    serieId: String?,
    copia: FechaDeSerie?,
    alSinSesion: () -> Unit,
    alCrearSerie: (String) -> Unit,
    alAgregar: (Int) -> Unit,
    onCerrar: () -> Unit,
) {
    val alcance = rememberCoroutineScope()
    val accion = rememberAccionEnHoja(alSinSesion, "agregar-fechas-${ev.id}")
    val zona = copia?.zonaHoraria ?: ev.zonaHoraria
    val primera = remember {
        if (copia != null) fechaSugerida(copia, System.currentTimeMillis())
        else FechaLocal.sumarDias(ev.inicioLocal, 7)?.takeIf { it > FechaLocal.ahoraEn(System.currentTimeMillis(), zona) }.orEmpty()
    }
    var fechas by remember { mutableStateOf(listOf(primera)) }
    var intento by remember { mutableStateOf(false) }
    val faltas = if (intento) faltasDeFechasNuevas(fechas, zona, System.currentTimeMillis()) else emptyMap()
    val agregar: (Boolean) -> Unit = { deTodosModos ->
        intento = true
        if (faltasDeFechasNuevas(fechas, zona, System.currentTimeMillis()).isEmpty()) {
            alcance.launch {
                val bien = accion.correr {
                    val serie = serieId ?: api.serieDesdeEvento(ev.id)
                    try {
                        api.agregarFechas(serie, cuerpoDeFechasNuevas(copia?.id ?: ev.id, fechas, deTodosModos))
                    } finally {
                        // La serie ya quedó creada aunque las fechas no hayan entrado: el siguiente intento usa la misma.
                        if (serieId == null) alCrearSerie(serie)
                    }
                }
                if (bien) alAgregar(fechas.size)
            }
        }
    }
    HojaDeGestion(
        titulo = "Agregar fechas",
        subtitulo = "Con las zonas, precios y artistas del ${FechaLocal.etiquetaDelDia(copia?.inicioLocal ?: ev.inicioLocal)}",
        onCerrar = onCerrar,
        conCambios = fechas != listOf(primera),
        fija = {
            MensajesDeAccion(accion)
            BotonBT(if (fechas.size == 1) "Agregar la fecha" else "Agregar ${fechas.size} fechas", { agregar(false) }, cargando = accion.trabajando)
            if (esChoqueDeRecinto(accion.error)) {
                BotonBT("Agregar de todos modos", { agregar(true) }, estilo = EstiloBoton.Secundario, habilitado = !accion.trabajando)
            }
        },
    ) {
        fechas.forEachIndexed { i, valor ->
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                CampoDeFecha(
                    if (fechas.size == 1) "Día y hora" else "Fecha ${i + 1}", valor,
                    { nuevo -> accion.limpiar(); fechas = fechas.toMutableList().also { it[i] = nuevo } },
                    Modifier.weight(1f), error = faltas[i], zonaHoraria = zona,
                )
                if (fechas.size > 1) {
                    V4BotonIcono(V4Gl.X, "Quitar la fecha ${i + 1}", { fechas = fechas.filterIndexed { j, _ -> j != i } }, Modifier.padding(top = 24.dp), tam = 48.dp)
                }
            }
        }
        BotonBT(
            "Otra fecha",
            { fechas = fechas + FechaLocal.sumarDias(fechas.last(), 7).orEmpty() },
            estilo = EstiloBoton.Secundario,
            habilitado = !accion.trabajando,
        )
    }
}

// ───────────────────────── Una fecha ─────────────────────────

private enum class Pregunta { REPROGRAMAR, SEPARAR, QUITAR }

@Composable
private fun HojaDeUnaFecha(
    api: AdminEventosApi,
    serieId: String,
    fecha: FechaDeSerie,
    esLaUnica: Boolean,
    alSinSesion: () -> Unit,
    alTerminar: (String) -> Unit,
    alSeparar: () -> Unit,
    alQuitar: () -> Unit,
    onEditarTodo: (SeccionDeEdicion?) -> Unit,
    onCerrar: () -> Unit,
) {
    val alcance = rememberCoroutineScope()
    val accion = rememberAccionEnHoja(alSinSesion, "fecha-${fecha.id}")
    val inicial = remember(fecha.id) { fechaParaEditar(fecha) }
    var g by remember(fecha.id) { mutableStateOf(inicial) }
    var intento by remember { mutableStateOf(false) }
    var pregunta by remember { mutableStateOf<Pregunta?>(null) }
    val editable = fecha.seEdita(System.currentTimeMillis())
    val reprogramar = esReprogramar(fecha, g)
    val faltas = if (intento) faltasDeFecha(fecha, g, System.currentTimeMillis()) else emptyMap()

    val guardar: (Boolean) -> Unit = { deTodosModos ->
        alcance.launch {
            var avisados = 0
            val bien = accion.correr {
                val cuerpo: JSONObject = cuerpoDeFecha(fecha, g)
                if (deTodosModos) cuerpo.put("force", true)
                // Primero lo demás: si algo no pasa, todavía no se avisó a nadie.
                if (cuerpo.length() > 0) api.guardarFecha(serieId, fecha.id, cuerpo)
                if (reprogramar) avisados = api.reprogramar(fecha.id, cuerpoDeReprogramar(fecha, g))
            }
            if (bien) {
                alTerminar(
                    when {
                        !reprogramar -> "Fecha guardada."
                        avisados == 1 -> "Fecha reprogramada. Se avisa a 1 comprador."
                        else -> "Fecha reprogramada. Se avisa a ${FormatoEquipo.entero(avisados)} compradores."
                    },
                )
            }
        }
    }

    HojaDeGestion(
        titulo = FechaLocal.etiquetaDelDia(fecha.inicioLocal).replaceFirstChar { it.uppercase() }.ifBlank { "Fecha" },
        subtitulo = listOf(FormatoEquipo.boletos(fecha.vendidos) + if (fecha.vendidos == 1) " vendido" else " vendidos", fecha.recintoNombre)
            .filter { it.isNotBlank() }.joinToString(" · "),
        onCerrar = onCerrar,
        conCambios = g != inicial,
        fija = if (!editable) null else ({
            MensajesDeAccion(accion)
            BotonBT(
                if (reprogramar) "Reprogramar y avisar" else "Guardar cambios",
                {
                    intento = true
                    when {
                        faltasDeFecha(fecha, g, System.currentTimeMillis()).isNotEmpty() -> Unit
                        g.copy(motivo = "") == inicial -> onCerrar()
                        reprogramar -> pregunta = Pregunta.REPROGRAMAR
                        else -> guardar(false)
                    }
                },
                cargando = accion.trabajando,
            )
            if (!reprogramar && esChoqueDeRecinto(accion.error)) {
                BotonBT("Guardar de todos modos", { guardar(true) }, estilo = EstiloBoton.Secundario, habilitado = !accion.trabajando)
            }
        }),
    ) {
        if (editable) {
            CampoDeFecha("Día y hora", g.inicio, { accion.limpiar(); g = conInicio(g, it) }, error = faltas["inicio"], zonaHoraria = fecha.zonaHoraria)
            CampoDeFecha("Abren puertas", g.puertas, { accion.limpiar(); g = g.copy(puertas = it) }, error = faltas["puertas"], opcional = true, zonaHoraria = fecha.zonaHoraria)
            if (reprogramar) {
                CampoDeTextoLargo(
                    g.motivo, { g = g.copy(motivo = it) }, "Motivo del cambio", error = faltas["motivo"],
                    ayuda = "Ya hay compras: cada comprador recibe un correo con la nueva fecha y este motivo.",
                    lineasMinimas = 2, maximoDeLetras = 300,
                )
            }
            FilaConInterruptor("Mostrar en la cartelera", null, !g.oculta, { g = g.copy(oculta = !it) }, habilitado = !accion.trabajando)
        }
        V4GrupoAdmin(
            filas = buildList {
                add(DatosFila("Editar evento", Ph.Gear, "Zonas, precios, artistas y publicación", onClick = { onEditarTodo(null) }))
                if (!esLaUnica) add(DatosFila("Separar de las demás", Ph.Copy, onClick = { pregunta = Pregunta.SEPARAR }))
                if (fecha.seQuita) {
                    add(DatosFila("Quitar borrador", Ph.CalendarX, peligro = true, onClick = { pregunta = Pregunta.QUITAR }))
                } else if (editable) {
                    add(DatosFila("Cancelar fecha", Ph.CalendarX, "Devuelve el dinero de sus órdenes", peligro = true, onClick = { onEditarTodo(SeccionDeEdicion.CANCELAR) }))
                }
            },
        )
        if (!editable) MensajesDeAccion(accion)
    }

    when (pregunta) {
        Pregunta.REPROGRAMAR -> ConfirmacionBT(
            titulo = "¿Reprogramar esta fecha?",
            mensaje = "Pasa a ${FechaLocal.etiqueta(g.inicio)}. Se manda un correo a cada comprador y no se puede deshacer.",
            textoAccion = "Reprogramar y avisar",
            onConfirmar = { pregunta = null; guardar(false) },
            onCancelar = { pregunta = null },
        )
        Pregunta.SEPARAR -> ConfirmacionBT(
            titulo = "¿Separar esta fecha?",
            mensaje = "Sigue con sus ventas y precios, pero deja de aparecer junto a las demás fechas.",
            textoAccion = "Separar",
            onConfirmar = {
                pregunta = null
                alcance.launch { if (accion.correr { api.separarFecha(serieId, fecha.id) }) alSeparar() }
            },
            onCancelar = { pregunta = null },
        )
        Pregunta.QUITAR -> ConfirmacionBT(
            titulo = "¿Quitar este borrador?",
            mensaje = "Se borra este borrador. Las demás fechas no cambian.",
            textoAccion = "Quitar borrador",
            onConfirmar = {
                pregunta = null
                alcance.launch { if (accion.correr { api.quitarFecha(serieId, fecha.id) }) alQuitar() }
            },
            onCancelar = { pregunta = null },
            peligro = true,
        )
        null -> Unit
    }
}
