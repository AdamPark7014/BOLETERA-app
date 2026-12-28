package mx.boletera.mobile.ui.v4

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.HiloAbierto
import mx.boletera.mobile.data.HiloPendiente
import mx.boletera.mobile.data.MensajeDeHilo
import mx.boletera.mobile.data.PromotorSalaApi
import mx.boletera.mobile.data.SalaLogica
import mx.boletera.mobile.ui.admin.EstadoCarga
import mx.boletera.mobile.ui.admin.MensajesDeAccion
import mx.boletera.mobile.ui.admin.PullTodo
import mx.boletera.mobile.ui.admin.rememberAccionEnHoja
import mx.boletera.mobile.ui.admin.rememberCarga
import mx.boletera.mobile.ui.comun.barrasYTeclado

private const val REFRESCO_LISTA_MS = 20_000L
private const val REFRESCO_CHAT_MS = 8_000L

/**
 * «Mensajes»: lo que los organizadores le escriben al equipo y espera respuesta, de todos los eventos. Se abre uno y se contesta como en
 * cualquier chat. La API decide qué ve cada quien (`client-hub/inbox`). Gemela de `V4AdminMensajes.swift`.
 */
@Composable
internal fun V4MensajesPantalla(api: PromotorSalaApi, alSinSesion: () -> Unit, onCerrar: () -> Unit) {
    var abierto by rememberSaveable { mutableStateOf<String?>(null) }
    val alcance = rememberCoroutineScope()
    val carga = rememberCarga("mensajes-pendientes", REFRESCO_LISTA_MS, alSinSesion, recordar = true) { api.pendientes() }
    val hiloId = abierto
    BackHandler { if (hiloId != null) { abierto = null; alcance.launch { carga.cargar() } } else onCerrar() }
    V4Tema(columna = false) {
        Column(Modifier.fillMaxSize().pointerInput(Unit) {}.barrasYTeclado()) {
            if (hiloId != null) {
                Chat(api, hiloId, alSinSesion) { abierto = null; alcance.launch { carga.cargar() } }
                return@Column
            }
            V4BarraAdmin("Mensajes", onAtras = onCerrar)
            PullTodo(
                refrescando = carga.refrescando,
                alJalar = { alcance.launch { carga.cargar(conIndicador = true) } },
                modifier = Modifier.weight(1f).fillMaxWidth(),
            ) {
                Column(
                    Modifier.fillMaxSize().v4Desplazable().padding(horizontal = V4Dim.Pad).padding(top = 8.dp, bottom = 32.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Column(Modifier.widthIn(max = 704.dp).fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        when (val e = carga.estado) {
                            EstadoCarga.Cargando -> repeat(4) { V4Esqueleto(Modifier.fillMaxWidth().height(96.dp), V4Dim.RLg) }
                            is EstadoCarga.Fallo -> V4ErrorAdmin(e.error, onReintentar = { alcance.launch { carga.cargar() } })
                            is EstadoCarga.Listo -> {
                                e.aviso?.let { V4AvisoDeActualizacion(it, e.actualizadoMs) }
                                if (e.dato.isEmpty()) {
                                    V4Estado(
                                        glifo = V4Gl.CheckCircleFill, titulo = "Estás al día",
                                        detalle = "Cuando un organizador escriba, su mensaje sale aquí.", modulo = "soporte",
                                    )
                                }
                                e.dato.forEach { p -> TarjetaDeMensaje(p) { abierto = p.hilo.id } }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun TarjetaDeMensaje(p: HiloPendiente, onAbrir: () -> Unit) {
    val c = LocalV4.current
    val h = p.hilo
    V4Tarjeta(Modifier.fillMaxWidth(), onClick = onAbrir, etiquetaDeToque = "Abrir la conversación", relleno = PaddingValues(16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(h.titulo.ifBlank { "Conversación" }, color = c.tx, style = V4Letra.Strong, maxLines = 2, overflow = TextOverflow.Ellipsis)
                if (p.evento.isNotBlank()) Text(p.evento, color = c.tx2, style = V4Letra.Label, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            if (h.teToca) {
                Spacer(Modifier.width(12.dp))
                Box(Modifier.size(12.dp).clip(CircleShape).background(v4Acento("soporte", c.oscuro)).semantics { contentDescription = "Sin contestar" })
            }
        }
        Spacer(Modifier.height(10.dp))
        // Con letra enorme la fecha quedaba en una columna de cuatro renglones junto a las etiquetas: va debajo.
        val letraEnorme = androidx.compose.ui.platform.LocalDensity.current.fontScale >= 1.6f
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            if (h.prioridad == "URGENTE" || h.prioridad == "ALTA") {
                V4Insignia(SalaLogica.etiquetaDePrioridad(h.prioridad), if (h.prioridad == "URGENTE") V4Tono.Error else V4Tono.Atencion)
            }
            SalaLogica.etiquetaDeTema(h.tema).takeIf { it.isNotBlank() }?.let { V4Insignia(it, V4Tono.Neutro) }
            if (!letraEnorme) Text(
                FormatoEquipo.fechaHora24(h.ultimoMensaje), color = c.tx3, style = V4Letra.Meta, textAlign = TextAlign.End,
                modifier = Modifier.weight(1f),
            )
        }
        if (letraEnorme) Text(
            FormatoEquipo.fechaHora24(h.ultimoMensaje), color = c.tx3, style = V4Letra.Meta, modifier = Modifier.padding(top = 8.dp),
        )
    }
}

@Composable
private fun Chat(api: PromotorSalaApi, hiloId: String, alSinSesion: () -> Unit, onAtras: () -> Unit) {
    val alcance = rememberCoroutineScope()
    val carga = rememberCarga("mensajes-$hiloId", REFRESCO_CHAT_MS, alSinSesion) { api.hilo(hiloId) }
    val accion = rememberAccionEnHoja(alSinSesion, hiloId)
    var texto by rememberSaveable(hiloId) { mutableStateOf("") }
    Column(Modifier.fillMaxSize()) {
        when (val e = carga.estado) {
            EstadoCarga.Cargando -> {
                V4BarraAdmin("Conversación", onAtras = onAtras)
                Column(Modifier.padding(horizontal = V4Dim.Pad), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    repeat(3) { V4Esqueleto(Modifier.fillMaxWidth().height(72.dp), V4Dim.RLg) }
                }
            }
            is EstadoCarga.Fallo -> {
                V4BarraAdmin("Conversación", onAtras = onAtras)
                V4ErrorAdmin(e.error, onReintentar = { alcance.launch { carga.cargar() } })
            }
            is EstadoCarga.Listo -> {
                val a = e.dato
                V4BarraAdmin(a.hilo.titulo.ifBlank { "Conversación" }, onAtras = onAtras)
                Globos(a, Modifier.weight(1f))
                Column(
                    Modifier.fillMaxWidth().padding(horizontal = V4Dim.Pad, vertical = 10.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    MensajesDeAccion(accion)
                    if (a.puedeResponder && !a.hilo.resuelto) {
                        Redactar(texto, { texto = it }, accion.trabajando) {
                            alcance.launch { if (accion.correr { api.responder(hiloId, texto) }) { texto = ""; carga.cargar() } }
                        }
                    }
                    if (a.puedeCambiarEstado) {
                        V4Boton(
                            if (a.hilo.resuelto) "Reabrir" else "Marcar resuelta",
                            { alcance.launch { if (accion.correr { api.marcarResuelto(hiloId, !a.hilo.resuelto) }) carga.cargar() } },
                            estilo = V4EstiloBoton.Secundario, habilitado = !accion.trabajando,
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun Globos(a: HiloAbierto, modifier: Modifier) {
    val estado = rememberLazyListState()
    // Al abrir y con cada mensaje nuevo se ve lo último.
    LaunchedEffect(a.mensajes.size) { if (a.mensajes.isNotEmpty()) estado.scrollToItem(a.mensajes.lastIndex) }
    LazyColumn(
        modifier.fillMaxWidth(), state = estado, contentPadding = PaddingValues(horizontal = V4Dim.Pad, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) { items(a.mensajes, key = { it.id }) { Globo(it) } }
}

/** Lo tuyo a la derecha en el color del módulo; lo demás a la izquierda. Una nota interna lo dice: el organizador no la ve. */
@Composable
private fun Globo(m: MensajeDeHilo) {
    val c = LocalV4.current
    val hora = m.creado.takeIf { it.isNotBlank() }?.let { FormatoEquipo.fechaHora24(it) }.orEmpty()
    if (!SalaLogica.esMensajeDePersona(m)) {
        Text(m.texto, color = c.tx3, style = V4Letra.Meta, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp))
        return
    }
    val forma = RoundedCornerShape(20.dp, 20.dp, if (m.mio) 6.dp else 20.dp, if (m.mio) 20.dp else 6.dp)
    Box(Modifier.fillMaxWidth(), contentAlignment = if (m.mio) Alignment.CenterEnd else Alignment.CenterStart) {
        Column(
            Modifier.widthIn(max = 480.dp)
                .padding(start = if (m.mio) 48.dp else 0.dp, end = if (m.mio) 0.dp else 48.dp)
                .clip(forma)
                .then(if (m.mio) Modifier.background(v4Degradado("soporte")) else Modifier.background(c.card))
                .padding(horizontal = 14.dp, vertical = 10.dp)
                .semantics(mergeDescendants = true) {},
        ) {
            val suave = if (m.mio) Color.White.copy(alpha = 0.86f) else c.tx2
            if (!m.mio) Text(SalaLogica.autorDe(m), color = suave, style = V4Letra.Label)
            if (m.interno) Text("Nota interna", color = suave, style = V4Letra.Label)
            Text(m.texto, color = if (m.mio) Color.White else c.tx, style = V4Letra.Body)
            if (hora.isNotEmpty()) Text(hora, color = suave, style = V4Letra.Meta, modifier = Modifier.align(Alignment.End))
        }
    }
}

@Composable
private fun Redactar(texto: String, onCambio: (String) -> Unit, enviando: Boolean, onEnviar: () -> Unit) {
    val c = LocalV4.current
    val listo = SalaLogica.puedeEnviar(texto) && !enviando
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Box(
            Modifier.weight(1f).heightIn(min = 52.dp).clip(RoundedCornerShape(26.dp)).background(c.card).padding(horizontal = 18.dp, vertical = 14.dp),
            contentAlignment = Alignment.CenterStart,
        ) {
            if (texto.isEmpty()) Text("Escribe tu respuesta", color = c.tx3, style = V4Letra.Body)
            BasicTextField(
                texto, { if (it.length <= SalaLogica.TEXTO_MAXIMO) onCambio(it) }, textStyle = V4Letra.Body.copy(color = c.tx),
                cursorBrush = SolidColor(c.tx), maxLines = 5,
                modifier = Modifier.fillMaxWidth().semantics { contentDescription = "Tu respuesta" },
            )
        }
        Box(
            Modifier.size(52.dp).clip(CircleShape)
                .then(if (listo) Modifier.background(v4Degradado("soporte")) else Modifier.background(c.bg2))
                .clickable(enabled = listo, role = Role.Button, onClick = onEnviar)
                .semantics { contentDescription = "Enviar" },
            contentAlignment = Alignment.Center,
        ) {
            if (enviando) CircularProgressIndicator(Modifier.size(22.dp), color = c.tx2, strokeWidth = 2.dp)
            else V4Icono(V4Gl.PaperPlaneTiltFill, if (listo) Color.White else c.tx3, tam = 22.dp)
        }
    }
}
