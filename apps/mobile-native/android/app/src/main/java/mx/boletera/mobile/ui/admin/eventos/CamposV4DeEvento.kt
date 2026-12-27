package mx.boletera.mobile.ui.admin.eventos

import mx.boletera.mobile.ui.v4.sinPuntoAlInicio
import mx.boletera.mobile.ui.comprador.letraGrande
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.AdminFechaZona
import mx.boletera.mobile.data.CATEGORIAS_DE_EVENTO
import mx.boletera.mobile.data.FechaLocal
import mx.boletera.mobile.data.RecintoOpcion
import mx.boletera.mobile.ui.admin.Carga
import mx.boletera.mobile.ui.admin.EstadoCarga
import mx.boletera.mobile.ui.admin.HojaDeGestion
import mx.boletera.mobile.ui.comun.DatosFila
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.v4.LocalV4
import mx.boletera.mobile.ui.v4.V4AvisoDeCrear
import mx.boletera.mobile.ui.v4.V4Boton
import mx.boletera.mobile.ui.v4.V4CampoQueSeToca
import mx.boletera.mobile.ui.v4.V4Chip
import mx.boletera.mobile.ui.v4.V4Dim
import mx.boletera.mobile.ui.v4.V4Esqueleto
import mx.boletera.mobile.ui.v4.V4EnlaceConGlifo
import mx.boletera.mobile.ui.v4.V4EstiloBoton
import mx.boletera.mobile.ui.v4.V4Gl
import mx.boletera.mobile.ui.v4.V4GrupoAdmin
import mx.boletera.mobile.ui.v4.V4Icono
import mx.boletera.mobile.ui.v4.V4Letra
import mx.boletera.mobile.ui.v4.V4Tono

/*
 * Los campos de «Crear evento» con la letra y los colores del sistema v4: fecha y hora con el selector de siempre, recinto con su
 * ficha (nombre, ciudad, lugares y si ya tiene mapa) y las categorías en fichas. La lógica es la de `CamposDeEvento.kt`; solo
 * cambia cómo se ve. Los campos de ese archivo siguen sirviendo a las hojas de edición que aún no son v4.
 */

/**
 * Fecha y hora de un evento: el valor con el formato de siempre o el `marcador` en gris («Sin fin», «Al publicar»). Si es opcional
 * lleva una X para vaciarla. `glifo`: el calendario, o el reloj para las horas. El valor es la hora del recinto (`YYYY-MM-DDTHH:mm`).
 */
@Composable
internal fun V4CampoDeFecha(
    etiqueta: String,
    valor: String,
    onCambio: (String) -> Unit,
    modifier: Modifier = Modifier,
    marcador: String = "Elegir fecha y hora",
    error: String? = null,
    aviso: String? = null,
    ayuda: String? = null,
    opcional: Boolean = false,
    zonaHoraria: String? = null,
    sobreHueco: Boolean = false,
    reloj: Boolean = false,
) {
    var abierto by remember { mutableStateOf(false) }
    // «Hora de Cancún» debajo del campo cuando la zona del evento no marca lo mismo que Ciudad de México.
    val nota = remember(valor, zonaHoraria) { zonaHoraria?.let { AdminFechaZona.notaDeLocal(it, valor.ifBlank { null }) } }
    V4CampoQueSeToca(
        etiqueta = etiqueta,
        texto = FechaLocal.etiqueta(valor),
        marcador = marcador,
        onClick = { abierto = true },
        modifier = modifier,
        glifo = if (reloj) V4Gl.Clock else V4Gl.CalendarDots,
        error = error,
        aviso = aviso,
        ayuda = listOfNotNull(ayuda, nota).joinToString(" · ").ifBlank { null },
        sobreHueco = sobreHueco,
        alQuitar = if (opcional) ({ onCambio("") }) else null,
    )
    if (abierto) {
        SelectorDeFechaYHora(
            titulo = etiqueta,
            inicial = valor,
            zonaHoraria = zonaHoraria,
            onElegir = { onCambio(it); abierto = false },
            onCerrar = { abierto = false },
        )
    }
}

/**
 * El recinto del evento como ficha: nombre, «Ciudad · N lugares» y si ya tiene mapa; al tocarla abre la lista para cambiarlo.
 * Mientras llegan los recintos va un esqueleto y si fallan, un aviso con «Reintentar». Debajo, el enlace al mapa del recinto.
 */
@Composable
internal fun V4CampoDeRecinto(
    recintos: Carga<List<RecintoOpcion>>,
    elegidoId: String,
    onElegir: (RecintoOpcion) -> Unit,
    modifier: Modifier = Modifier,
    error: String? = null,
    habilitado: Boolean = true,
    nota: String? = null,
    onAbrirRecintos: (() -> Unit)? = null,
    sobreHueco: Boolean = false,
) {
    val c = LocalV4.current
    var abierto by remember { mutableStateOf(false) }
    val alcance = rememberCoroutineScope()
    Column(modifier.fillMaxWidth()) {
        Text("Recinto", color = if (error != null) c.bad else c.tx2, style = V4Letra.LabelStrong, modifier = Modifier.padding(bottom = 8.dp))
        when (val e = recintos.estado) {
            EstadoCarga.Cargando -> V4Esqueleto(Modifier.fillMaxWidth().heightIn(min = 76.dp), radio = V4Dim.RMd)
            is EstadoCarga.Fallo -> Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                V4AvisoDeCrear(listOf("No se pudieron cargar los recintos. ${e.error.mensaje}"), tono = V4Tono.Error)
                V4Boton(
                    "Reintentar",
                    { alcance.launch { recintos.cargar(conIndicador = true) } },
                    estilo = V4EstiloBoton.Secundario,
                    icono = V4Gl.ArrowClockwise,
                    anchoCompleto = false,
                )
            }
            is EstadoCarga.Listo -> {
                val lista = e.dato
                val elegido = lista.firstOrNull { it.id == elegidoId }
                val forma = RoundedCornerShape(V4Dim.RMd)
                Row(
                    Modifier
                        .fillMaxWidth()
                        .heightIn(min = 76.dp)
                        .clip(forma)
                        .background(if (sobreHueco) c.card else c.bg)
                        .border(if (error != null) 2.dp else 1.dp, if (error != null) c.bad else c.line2, forma)
                        .clickable(enabled = habilitado, role = Role.Button, onClickLabel = "Elegir recinto") { abierto = true }
                        .padding(horizontal = 12.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    // Sin dibujo del plano en la lista de recintos del API (solo cuenta secciones): un mosaico con el glifo del mapa.
                    Box(
                        Modifier.size(52.dp).clip(RoundedCornerShape(V4Dim.RSm)).background(c.card).border(1.dp, c.line, RoundedCornerShape(V4Dim.RSm)),
                        contentAlignment = Alignment.Center,
                    ) { V4Icono(V4Gl.MapTrifoldFill, if (elegido?.tieneMapa == true) c.goldText else c.tx3, tam = 26.dp) }
                    Spacer(Modifier.width(14.dp))
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        if (elegido == null) {
                            Text("Elegir recinto", color = c.tx3, style = V4Letra.Strong)
                        } else {
                            Text(elegido.nombre, color = c.tx, style = V4Letra.Strong, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            Text("${elegido.subtitulo} · ${elegido.textoDelMapa}".sinPuntoAlInicio(), color = c.tx2, style = V4Letra.Meta, maxLines = if (letraGrande()) 4 else 2, overflow = TextOverflow.Ellipsis)
                        }
                    }
                    Box(Modifier.size(V4Dim.Tap), contentAlignment = Alignment.Center) { V4Icono(V4Gl.CaretDown, c.tx2, tam = 20.dp) }
                }
                val abajo = error ?: nota
                if (abajo != null) {
                    Text(abajo, color = if (error != null) c.bad else c.tx3, style = V4Letra.Meta, modifier = Modifier.padding(top = 6.dp))
                }
                if (onAbrirRecintos != null) {
                    V4EnlaceConGlifo(
                        if (elegido != null && elegido.tieneMapa) "Ver o editar el mapa del recinto" else "Crear el mapa del recinto",
                        onAbrirRecintos,
                        Modifier.padding(top = 4.dp),
                        glifo = V4Gl.MapTrifold,
                    )
                }
                if (abierto) {
                    HojaDeGestion(titulo = "Recinto", subtitulo = "El mapa y el aforo salen del recinto que elijas.", onCerrar = { abierto = false }, textoCerrar = "Cancelar") {
                        if (lista.isEmpty()) {
                            V4AvisoDeCrear(listOf("Esta organización todavía no tiene recintos. Créalos en Recintos y vuelve."))
                        } else {
                            V4GrupoAdmin(
                                filas = lista.map { r ->
                                    DatosFila(
                                        titulo = r.nombre,
                                        icono = Ph.MapPin,
                                        subtitulo = "${r.subtitulo} · ${r.textoDelMapa}",
                                        marcada = r.id == elegidoId,
                                        onClick = { onElegir(r); abierto = false },
                                    )
                                },
                            )
                        }
                        if (onAbrirRecintos != null) {
                            V4Boton(
                                "Crear o editar recintos y mapas",
                                { abierto = false; onAbrirRecintos() },
                                estilo = V4EstiloBoton.Secundario,
                                icono = V4Gl.MapTrifold,
                            )
                        }
                    }
                }
            }
        }
    }
}

/** Las once categorías del panel como fichas que se acomodan en renglones: la elegida en negro con letra champaña. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun V4ChipsDeCategoria(
    elegida: String,
    onElegir: (String) -> Unit,
    modifier: Modifier = Modifier,
    habilitado: Boolean = true,
    derechaDeEtiqueta: (@Composable () -> Unit)? = null,
) {
    val c = LocalV4.current
    Column(modifier.fillMaxWidth()) {
        Row(Modifier.fillMaxWidth().padding(bottom = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("Categoría", color = c.tx2, style = V4Letra.LabelStrong, modifier = Modifier.weight(1f))
            derechaDeEtiqueta?.invoke()
        }
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            CATEGORIAS_DE_EVENTO.forEach { cat ->
                V4Chip(cat.etiqueta, seleccionado = cat.clave == elegida, onClick = { if (habilitado) onElegir(cat.clave) })
            }
        }
    }
}

/** Un nombre con su X para quitarlo (los artistas del borrador): ficha gris de 48 dp. */
@Composable
internal fun V4FichaConQuitar(texto: String, onQuitar: () -> Unit, modifier: Modifier = Modifier) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(50)
    Row(
        modifier
            .heightIn(min = V4Dim.Tap)
            .clip(forma)
            .background(c.bg)
            .border(1.dp, c.line2, forma)
            .clickable(role = Role.Button, onClickLabel = "Quitar a $texto", onClick = onQuitar)
            .padding(start = 16.dp, end = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(texto, color = c.tx, style = V4Letra.LabelStrong, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
        Spacer(Modifier.width(8.dp))
        V4Icono(V4Gl.X, c.tx2, tam = 16.dp)
    }
}
