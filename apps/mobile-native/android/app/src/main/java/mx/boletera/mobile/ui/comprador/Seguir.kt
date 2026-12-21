package mx.boletera.mobile.ui.comprador

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.produceState
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import mx.boletera.mobile.ui.v4.LocalV4
import mx.boletera.mobile.ui.v4.LocalV4Tinte
import mx.boletera.mobile.ui.v4.V4Letra
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.net.URLEncoder
import mx.boletera.mobile.data.ApiClient
import mx.boletera.mobile.data.AvisoDeVentaPropio
import mx.boletera.mobile.data.EstadoSeguir
import mx.boletera.mobile.data.FechaDeSeguido
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.SessionStore
import mx.boletera.mobile.data.Seguido
import mx.boletera.mobile.data.TipoSeguido
import mx.boletera.mobile.data.parseAvisosDeVentaPropios
import mx.boletera.mobile.data.parseEstadoSeguir
import mx.boletera.mobile.data.parseFechasDeSeguidos
import mx.boletera.mobile.data.parseSeguidos
import mx.boletera.mobile.data.rutaDeAvisoDeVenta
import mx.boletera.mobile.data.rutaDeSeguir
import mx.boletera.mobile.data.textoDeFalla
import mx.boletera.mobile.data.textoDeSeguidores
import mx.boletera.mobile.ui.BtLetra
import mx.boletera.mobile.ui.BtRadio
import mx.boletera.mobile.ui.BtTamano
import mx.boletera.mobile.ui.LocalBt
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Ph

/*
 * Seguir artistas y recintos, y «Avísame cuando abra la venta» (paridad con la tienda web). Cada pieza se sostiene sola: arma su
 * propio cliente del API con la sesión guardada (como ya hacen las demás pantallas), así que cualquier pantalla del comprador
 * puede ponerla sin cablear nada. La regla de negocio es del API (`me/follows`, `me/sale-alerts`).
 */

private suspend fun <T> intento(bloque: suspend () -> T): Result<T> =
    try {
        Result.success(bloque())
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        Result.failure(e)
    }

@Composable
private fun rememberApiPropia(): ApiClient {
    val contexto = LocalContext.current
    return remember { ApiClient(SessionStore(contexto)) }
}

/** El id del recinto, que el API pide para seguirlo: si la ficha ya lo trae se usa; si no, se busca por su `slug` (null mientras llega o si falla). */
@Composable
fun rememberIdDeRecinto(slug: String?, idConocido: String? = null): String? {
    val api = rememberApiPropia()
    val id by produceState<String?>(null, slug, idConocido) {
        value = null
        if (idConocido != null || slug.isNullOrBlank()) return@produceState
        val ruta = "discovery/venues/" + URLEncoder.encode(slug, "UTF-8").replace("+", "%20")
        value = intento { api.get(ruta, auth = false) }.getOrNull()
            ?.let { cuerpo -> runCatching { JSONObject(cuerpo).optString("id") }.getOrNull() }
            ?.takeIf { it.isNotBlank() }
    }
    return idConocido ?: id
}

/**
 * «Seguir» / «Siguiendo»: una píldora de 48 dp con el número de seguidores al lado. `objetivoId` null (todavía no se sabe el id)
 * la deja apagada. Un fallo se dice debajo, en español, sin tirar la pantalla.
 */
@Composable
fun BotonSeguir(
    tipo: TipoSeguido,
    objetivoId: String?,
    nombre: String,
    modifier: Modifier = Modifier,
    /** Con la piel v4 (ficha del evento): píldora del color del evento, igual que los botones redondos de su tarjeta. */
    v4: Boolean = false,
) {
    val bt = LocalBt.current
    val c4 = LocalV4.current
    val t4 = LocalV4Tinte.current
    val api = rememberApiPropia()
    val alcance = rememberCoroutineScope()
    var estado by remember(objetivoId) { mutableStateOf<EstadoSeguir?>(null) }
    var ocupado by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(tipo, objetivoId) {
        val id = objetivoId ?: return@LaunchedEffect
        intento { api.get(rutaDeSeguir(tipo, id)) }.onSuccess { estado = parseEstadoSeguir(it) }
    }

    val siguiendo = estado?.siguiendo == true
    val forma = RoundedCornerShape(BtRadio.Pill)
    Column(modifier, verticalArrangement = Arrangement.spacedBy(Esp.Mini)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Esp.S + Esp.Mini)) {
            Row(
                Modifier
                    .heightIn(min = BtTamano.TactilMinimo)
                    .clip(forma)
                    .background(
                        if (v4) (if (siguiendo) c4.ink else t4.evSoft)
                        else if (siguiendo) bt.goldWash else Color.Transparent,
                    )
                    .then(if (v4) Modifier else Modifier.border(BorderStroke(1.dp, if (siguiendo) bt.goldDeep else bt.line), forma))
                    .semantics {
                        role = Role.Switch
                        selected = siguiendo
                        contentDescription = if (siguiendo) "Dejar de seguir a $nombre" else "Seguir a $nombre"
                    }
                    .clickable(enabled = objetivoId != null && !ocupado) {
                        val id = objetivoId ?: return@clickable
                        alcance.launch {
                            ocupado = true
                            error = null
                            val quiereSeguir = !siguiendo
                            intento { if (quiereSeguir) api.post(rutaDeSeguir(tipo, id)) else api.delete(rutaDeSeguir(tipo, id)) }
                                .onSuccess { cuerpo ->
                                    val leido = parseEstadoSeguir(cuerpo)
                                    estado = EstadoSeguir(quiereSeguir, leido.seguidores ?: estado?.seguidores)
                                }
                                .onFailure { error = textoDeFalla(it, "guardar esto") }
                            ocupado = false
                        }
                    }
                    .padding(horizontal = Esp.M),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(Esp.S),
            ) {
                Icon(
                    if (siguiendo) Ph.Check else Ph.Plus,
                    contentDescription = null,
                    tint = if (v4) (if (siguiendo) c4.onInk else t4.evInk) else if (siguiendo) bt.goldText else bt.text1,
                    modifier = Modifier.size(BtTamano.IconoFila),
                )
                Text(
                    if (siguiendo) "Siguiendo" else "Seguir",
                    style = if (v4) V4Letra.LabelStrong else BtLetra.BodyStrong.estilo,
                    color = if (v4) (if (siguiendo) c4.onInk else t4.evInk) else if (siguiendo) bt.goldText else bt.text1,
                    maxLines = 1,
                )
            }
            textoDeSeguidores(estado?.seguidores)?.let {
                Text(it, style = if (v4) V4Letra.Meta else BtLetra.Caption.estilo, color = if (v4) c4.tx3 else bt.text2, maxLines = 1)
            }
        }
        error?.let { Text(it, style = if (v4) V4Letra.Meta else BtLetra.Caption.estilo, color = if (v4) c4.bad else bt.danger) }
    }
}

/**
 * «Avísame cuando abra la venta»: el aviso se guarda en la cuenta (`me/sale-alerts`). Una vez puesto, el botón dice que ya
 * quedó y deja quitarlo con un toque. `cuando` es el texto «Venta abre mañana 11:00 a. m.» si se sabe.
 */
@Composable
fun AvisoDeVentaProxima(eventId: String, cuando: String?, modifier: Modifier = Modifier) {
    val bt = LocalBt.current
    val api = rememberApiPropia()
    val alcance = rememberCoroutineScope()
    var puesto by remember(eventId) { mutableStateOf<Boolean?>(null) }
    var ocupado by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(eventId) {
        intento { api.get("me/sale-alerts") }.onSuccess { cuerpo ->
            puesto = parseAvisosDeVentaPropios(cuerpo).any { it.eventId == eventId }
        }
    }

    val forma = RoundedCornerShape(BtRadio.Lg)
    Column(
        modifier
            .fillMaxWidth()
            .clip(forma)
            .background(bt.surface2)
            .border(1.dp, bt.line, forma)
            .padding(Esp.M),
        verticalArrangement = Arrangement.spacedBy(Esp.S),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(Ph.Bell, contentDescription = null, tint = bt.gold, modifier = Modifier.size(24.dp))
            Spacer(Modifier.width(Esp.S + Esp.Mini))
            Text(
                cuando ?: "La venta todavía no abre",
                style = BtLetra.Subhead.estilo,
                color = bt.text1,
                maxLines = 3,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f).semantics { heading() },
            )
        }
        Text(
            if (puesto == true) "Listo: te avisamos en cuanto abra. Puedes quitar el aviso cuando quieras."
            else "Pon un aviso y te decimos en cuanto se puedan comprar los boletos.",
            style = BtLetra.Callout.estilo,
            color = bt.text2,
        )
        BotonBT(
            if (puesto == true) "Quitar mi aviso" else "Avísame cuando abra la venta",
            onClick = {
                alcance.launch {
                    ocupado = true
                    error = null
                    val poner = puesto != true
                    intento { if (poner) api.post(rutaDeAvisoDeVenta(eventId)) else api.delete(rutaDeAvisoDeVenta(eventId)) }
                        .onSuccess { puesto = poner }
                        .onFailure { error = textoDeFalla(it, "guardar tu aviso") }
                    ocupado = false
                }
            },
            estilo = if (puesto == true) EstiloBoton.Secundario else EstiloBoton.Primario,
            icono = if (puesto == true) Ph.Check else Ph.Bell,
            habilitado = !ocupado && puesto != null,
            cargando = ocupado,
        )
        error?.let { Text(it, style = BtLetra.Caption.estilo, color = bt.danger) }
    }
}

/** Lo que carga [SeccionSiguiendo]. */
private class DatosSiguiendo(
    val fechas: List<FechaDeSeguido>,
    val seguidos: List<Seguido>,
    val avisos: List<AvisoDeVentaPropio>,
) {
    val vacio: Boolean get() = fechas.isEmpty() && seguidos.isEmpty() && avisos.isEmpty()
}

/**
 * Para el Perfil: «De quienes sigues» (próximas fechas), a quién sigue y sus avisos de venta. No ocupa lugar si no hay nada
 * (el botón «Seguir» está en la ficha del evento y en la página de cada artista). `onAbrirEvento` recibe el slug del evento.
 */
@Composable
fun SeccionSiguiendo(
    modifier: Modifier = Modifier,
    onAbrirEvento: ((slug: String) -> Unit)? = null,
) {
    val bt = LocalBt.current
    val api = rememberApiPropia()
    val alcance = rememberCoroutineScope()
    var datos by remember { mutableStateOf<DatosSiguiendo?>(null) }
    var avisosQuitados by remember { mutableStateOf(setOf<String>()) }
    var error by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(Unit) {
        val fechas = intento { api.get("me/follows/events") }.getOrNull()?.let { parseFechasDeSeguidos(it) }.orEmpty()
        val seguidos = intento { api.get("me/follows") }.getOrNull()?.let { parseSeguidos(it) }.orEmpty()
        val avisos = intento { api.get("me/sale-alerts") }.getOrNull()?.let { parseAvisosDeVentaPropios(it) }.orEmpty()
        datos = DatosSiguiendo(fechas.take(6), seguidos, avisos)
    }

    val d = datos ?: return
    val avisos = d.avisos.filter { it.eventId !in avisosQuitados }
    if (d.fechas.isEmpty() && d.seguidos.isEmpty() && avisos.isEmpty()) return

    val forma = RoundedCornerShape(BtRadio.Lg)
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Esp.S)) {
        if (d.fechas.isNotEmpty()) {
            Text("De quienes sigues", style = BtLetra.Headline.estilo, color = bt.text1, modifier = Modifier.semantics { heading() })
            d.fechas.forEach { f ->
                Column(
                    Modifier
                        .fillMaxWidth()
                        .clip(forma)
                        .background(bt.surface2)
                        .border(1.dp, bt.line, forma)
                        .then(if (onAbrirEvento != null) Modifier.clickable(role = Role.Button, onClickLabel = "Abrir ${f.titulo}") { onAbrirEvento(f.slug) } else Modifier)
                        .padding(Esp.M),
                    verticalArrangement = Arrangement.spacedBy(2.dp),
                ) {
                    Text(f.titulo, style = BtLetra.BodyStrong.estilo, color = bt.text1, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    val cuando = listOfNotNull(diaYHora(f.inicio, f.timezone).takeIf { it.isNotEmpty() }, f.recinto).joinToString(" · ")
                    if (cuando.isNotEmpty()) Text(cuando, style = BtLetra.Callout.estilo, color = bt.text2, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    f.porque?.let { Text("Porque sigues a $it", style = BtLetra.Caption.estilo, color = bt.goldText) }
                }
            }
        }
        if (d.seguidos.isNotEmpty()) {
            Text(
                "Sigues a " + d.seguidos.joinToString(", ") { it.nombre },
                style = BtLetra.Callout.estilo,
                color = bt.text2,
                maxLines = 3,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.padding(top = Esp.Mini),
            )
        }
        if (avisos.isNotEmpty()) {
            Text(
                "Tus avisos de venta",
                style = BtLetra.Headline.estilo,
                color = bt.text1,
                modifier = Modifier.padding(top = Esp.S).semantics { heading() },
            )
            avisos.forEach { a ->
                Row(
                    Modifier
                        .fillMaxWidth()
                        .clip(forma)
                        .background(bt.surface2)
                        .border(1.dp, bt.line, forma)
                        .padding(start = Esp.M, top = Esp.S, bottom = Esp.S, end = Esp.S),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(
                        Modifier
                            .weight(1f)
                            .then(if (onAbrirEvento != null) Modifier.clickable(role = Role.Button, onClickLabel = "Abrir ${a.titulo}") { onAbrirEvento(a.slug) } else Modifier),
                        verticalArrangement = Arrangement.spacedBy(2.dp),
                    ) {
                        Text(a.titulo, style = BtLetra.BodyStrong.estilo, color = bt.text1, maxLines = 2, overflow = TextOverflow.Ellipsis)
                        val estado = when {
                            a.ventaAbierta -> "La venta ya abrió. ¡Ya puedes comprar!"
                            FormatoEquipo.parseInstante(a.abreVenta) != null -> etiquetaVenta(a.abreVenta, System.currentTimeMillis()) ?: "La venta abre pronto"
                            else -> "Te avisamos cuando abra la venta"
                        }
                        Text(estado, style = BtLetra.Caption.estilo, color = if (a.ventaAbierta) bt.goldText else bt.text2, maxLines = 2)
                    }
                    Row(
                        Modifier
                            .heightIn(min = BtTamano.TactilMinimo)
                            .clip(RoundedCornerShape(BtRadio.Pill))
                            .clickable(role = Role.Button, onClickLabel = "Quitar el aviso de ${a.titulo}") {
                                alcance.launch {
                                    error = null
                                    intento { api.delete(rutaDeAvisoDeVenta(a.eventId)) }
                                        .onSuccess { avisosQuitados = avisosQuitados + a.eventId }
                                        .onFailure { error = textoDeFalla(it, "quitar el aviso") }
                                }
                            }
                            .padding(horizontal = Esp.S + Esp.Mini),
                        verticalAlignment = Alignment.CenterVertically,
                    ) { Text("Quitar", style = BtLetra.BodyStrong.estilo, color = bt.goldText) }
                }
            }
        }
        error?.let { Text(it, style = BtLetra.Caption.estilo, color = bt.danger) }
    }
}
