package mx.boletera.mobile.ui.admin.eventos

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.AdminEventosApi
import mx.boletera.mobile.data.ApiException
import mx.boletera.mobile.data.ArregloDePublicacion
import mx.boletera.mobile.data.CanalesDeVenta
import mx.boletera.mobile.data.EventoEditable
import mx.boletera.mobile.data.EventoPublicado
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.ListaDePublicacion
import mx.boletera.mobile.data.PuntoDePublicacion
import mx.boletera.mobile.data.REPARTOS_DE_CANALES
import mx.boletera.mobile.data.arregloDelPunto
import mx.boletera.mobile.data.bloqueosDeUnRechazo
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.admin.AvisoAmbar
import mx.boletera.mobile.ui.admin.Carta
import mx.boletera.mobile.ui.admin.CargaVista
import mx.boletera.mobile.ui.admin.ChipFiltro
import mx.boletera.mobile.ui.admin.Divisor
import mx.boletera.mobile.ui.admin.EstadoCarga
import mx.boletera.mobile.ui.admin.Esqueleto
import mx.boletera.mobile.ui.admin.FilaDeChips
import mx.boletera.mobile.ui.admin.HojaDeGestion
import mx.boletera.mobile.ui.admin.MensajesDeAccion
import mx.boletera.mobile.ui.admin.Texto
import mx.boletera.mobile.ui.admin.rememberAccionEnHoja
import mx.boletera.mobile.ui.admin.rememberCarga
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.CampoBT
import mx.boletera.mobile.ui.comun.ConfirmacionBT
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.Ph

/**
 * Publicar: la lista de lo que revisa el servidor (recinto, mapa, ventana de venta, zonas, pagos, reembolso, imágenes, canales, cupo),
 * lo que bloquea primero y, en cada punto, el botón que lleva a arreglarlo. Publicar siempre se puede tocar: si falta algo,
 * dice cuánto y no esconde el motivo. Antes de publicar de verdad se pide una confirmación.
 */
@Composable
internal fun HojaPublicarEvento(
    api: AdminEventosApi,
    ev: EventoEditable,
    alSinSesion: () -> Unit,
    alCambiar: () -> Unit,
    alArreglar: (ArregloDePublicacion) -> Unit,
    onCerrar: () -> Unit,
) {
    val piel = LocalPiel.current
    val alcance = rememberCoroutineScope()
    val lista = rememberCarga("publicar-${ev.id}", 0L, alSinSesion) { api.listaDePublicacion(ev.id) }
    val accion = rememberAccionEnHoja(alSinSesion, ev.id)
    val accionAforo = rememberAccionEnHoja(alSinSesion, "aforo-${ev.id}")
    var publicado by remember { mutableStateOf<EventoPublicado?>(null) }
    var bloqueos by remember { mutableStateOf(emptyList<String>()) }
    var confirmar by remember { mutableStateOf(false) }
    var faltaAlgo by remember { mutableStateOf<String?>(null) }
    val datos = (lista.estado as? EstadoCarga.Listo)?.dato

    fun publicar() {
        alcance.launch {
            bloqueos = emptyList()
            val bien = accion.correr {
                try {
                    publicado = api.publicar(ev.id)
                } catch (e: ApiException) {
                    bloqueos = bloqueosDeUnRechazo(e.body)
                    throw e
                }
            }
            lista.cargar()
            if (bien) alCambiar()
        }
    }

    HojaDeGestion(
        titulo = if (publicado != null || !ev.esBorrador) "Publicación" else "Publicar evento",
        subtitulo = ev.titulo,
        onCerrar = onCerrar,
        textoCerrar = if (publicado != null) "Listo" else "Cerrar",
        fija = if (ev.esBorrador && publicado == null) {
            {
                faltaAlgo?.let { Texto(it, tam = 14.sp, color = piel.peligro, peso = FontWeight.SemiBold) }
                MensajesDeAccion(accion)
                bloqueos.forEach { Texto("• $it", tam = 14.sp, color = piel.peligro) }
                BotonBT(
                    "Publicar evento",
                    {
                        val l = datos
                        when {
                            l == null -> faltaAlgo = "Estoy revisando el evento. Espera un momento."
                            !l.listo -> faltaAlgo = if (l.bloqueos == 1) "Antes de publicar falta resolver 1 cosa de la lista." else "Antes de publicar faltan ${l.bloqueos} cosas de la lista."
                            else -> { faltaAlgo = null; confirmar = true }
                        }
                    },
                    cargando = accion.trabajando,
                    icono = Ph.Broadcast,
                )
            }
        } else null,
    ) {
        val hecho = publicado
        if (hecho != null) {
            Carta {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Esp.M)) {
                    Icon(Ph.CheckCircleFill, contentDescription = null, tint = piel.exito, modifier = Modifier.size(32.dp))
                    Column {
                        Texto("Evento publicado", tam = 20.sp, peso = FontWeight.SemiBold)
                        Texto(
                            if (hecho.butacas > 0) "${FormatoEquipo.entero(hecho.butacas)} lugares en ${FormatoEquipo.entero(hecho.secciones)} secciones ya se pueden vender."
                            else "Ya se puede comprar.",
                            tam = 14.sp,
                            color = piel.tintaSuave,
                        )
                    }
                }
            }
        } else if (!ev.esBorrador) {
            AvisoAmbar("Este evento ya está publicado. Esta es la revisión de ahora.")
        }
        CargaVista(
            carga = lista,
            alReintentar = { alcance.launch { lista.cargar() } },
            esqueleto = {
                Column(verticalArrangement = Arrangement.spacedBy(Esp.S)) {
                    repeat(4) { Esqueleto(Modifier.fillMaxWidth().height(64.dp)) }
                }
            },
        ) { l ->
            ResumenDeLaLista(l)
            MensajesDeAccion(accionAforo)
            l.ordenados.forEachIndexed { i, p ->
                PuntoDeLaLista(
                    p,
                    trabajando = accionAforo.trabajando,
                    alArreglar = { arreglo ->
                        if (arreglo == ArregloDePublicacion.IGUALAR_AFORO) {
                            alcance.launch {
                                if (accionAforo.correr("Cupo igualado al mapa.") { api.igualarAforo(ev.id) }) {
                                    lista.cargar()
                                    alCambiar()
                                }
                            }
                        } else {
                            alArreglar(arreglo)
                        }
                    },
                )
                if (i < l.ordenados.lastIndex) Divisor()
            }
        }
    }

    if (confirmar) {
        ConfirmacionBT(
            titulo = "¿Publicar «${ev.titulo}»?",
            mensaje = "Desde este momento la gente lo ve y puede comprar. Lo que cambies después se aplica a la venta en vivo.",
            textoAccion = "Publicar ahora",
            onConfirmar = { confirmar = false; publicar() },
            onCancelar = { confirmar = false },
        )
    }
}

@Composable
private fun ResumenDeLaLista(l: ListaDePublicacion) {
    val piel = LocalPiel.current
    val color = when {
        l.bloqueos > 0 -> piel.peligro
        l.avisos > 0 -> piel.aviso
        else -> piel.exito
    }
    Carta {
        Texto(l.resumen, tam = 16.sp, peso = FontWeight.SemiBold, color = color)
        Box(
            Modifier.padding(top = Esp.S).fillMaxWidth().height(6.dp).clip(RoundedCornerShape(3.dp)).background(piel.borde),
        ) {
            val parte = if (l.total <= 0) 0f else (l.cumplidos.toFloat() / l.total).coerceIn(0f, 1f)
            Box(Modifier.fillMaxWidth(parte).height(6.dp).clip(RoundedCornerShape(3.dp)).background(color))
        }
        Texto("${l.cumplidos} de ${l.total} puntos en orden", tam = 14.sp, color = piel.tintaSuave, modifier = Modifier.padding(top = Esp.S))
    }
}

@Composable
private fun PuntoDeLaLista(p: PuntoDePublicacion, trabajando: Boolean, alArreglar: (ArregloDePublicacion) -> Unit) {
    val piel = LocalPiel.current
    val arreglo = arregloDelPunto(p)
    val (icono, color) = when {
        p.bloquea -> Ph.WarningOctagonFill to piel.peligro
        p.avisa -> Ph.WarningFill to piel.aviso
        else -> Ph.CheckCircleFill to piel.exito
    }
    Row(Modifier.fillMaxWidth().padding(vertical = Esp.S), horizontalArrangement = Arrangement.spacedBy(Esp.M)) {
        Icon(icono, contentDescription = if (p.bloquea) "Falta" else if (p.avisa) "Aviso" else "En orden", tint = color, modifier = Modifier.size(24.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(Esp.Mini)) {
            Texto(p.titulo, peso = FontWeight.SemiBold)
            Texto(p.mensaje, tam = 14.sp, color = piel.tintaSuave)
            if (p.detalle.isNotBlank()) Texto(p.detalle, tam = 14.sp, color = piel.tintaSuave)
            if ((p.bloquea || p.avisa) && arreglo != ArregloDePublicacion.NINGUNO) {
                BotonBT(
                    textoDelArreglo(arreglo, p),
                    { alArreglar(arreglo) },
                    estilo = EstiloBoton.Secundario,
                    anchoCompleto = false,
                    habilitado = !trabajando,
                    modifier = Modifier.padding(top = Esp.S),
                )
            }
        }
    }
}

private fun textoDelArreglo(a: ArregloDePublicacion, p: PuntoDePublicacion): String = when (a) {
    ArregloDePublicacion.HORARIOS -> "Completar los horarios"
    ArregloDePublicacion.CANALES -> "Repartir los canales"
    ArregloDePublicacion.POSTER -> "Agregar el arte"
    ArregloDePublicacion.ZONAS -> "Revisar las zonas"
    ArregloDePublicacion.DATOS -> "Revisar los datos"
    ArregloDePublicacion.IGUALAR_AFORO -> p.accion?.etiqueta?.takeIf { it.isNotBlank() } ?: "Igualar el cupo al mapa"
    ArregloDePublicacion.MAPA -> "Ver el mapa del recinto"
    ArregloDePublicacion.NINGUNO -> ""
}

// ───────────────────────── Canales de venta ─────────────────────────

/** Cómo se reparten los boletos entre la web y la app, la taquilla y los socios por API. Tiene que sumar 100 %. */
@Composable
internal fun HojaCanalesDeVenta(
    api: AdminEventosApi,
    ev: EventoEditable,
    alSinSesion: () -> Unit,
    alGuardado: () -> Unit,
    onCerrar: () -> Unit,
) {
    val piel = LocalPiel.current
    val alcance = rememberCoroutineScope()
    val accion = rememberAccionEnHoja(alSinSesion, ev.id)
    val inicial = ev.canales ?: CanalesDeVenta(100, 0, 0)
    var web by remember { mutableStateOf(inicial.web.toString()) }
    var taquilla by remember { mutableStateOf(inicial.taquilla.toString()) }
    var socios by remember { mutableStateOf(inicial.api.toString()) }
    var intento by remember { mutableStateOf(false) }
    val c = CanalesDeVenta(web.toIntOrNull() ?: 0, taquilla.toIntOrNull() ?: 0, socios.toIntOrNull() ?: 0)
    val error = if (intento && !c.suma100) "Tienen que sumar 100 %. Ahora suman ${c.total} %." else null

    HojaDeEdicion(
        titulo = "Canales de venta",
        subtitulo = "Qué parte de los boletos se vende por cada canal",
        accion = accion,
        onCerrar = onCerrar,
        alGuardar = {
            intento = true
            if (c.suma100) alcance.launch { if (accion.correr { api.guardarCanales(ev.id, c) }) alGuardado() }
        },
    ) {
        Texto("Repartos comunes", tam = 14.sp, color = piel.tintaSuave)
        FilaDeChips(envolver = true) {
            REPARTOS_DE_CANALES.forEach { (nombre, r) ->
                ChipFiltro(
                    nombre,
                    activo = c == r,
                    onClick = { web = r.web.toString(); taquilla = r.taquilla.toString(); socios = r.api.toString() },
                )
            }
        }
        for ((valor, alCambiar, etiqueta) in listOf(
            Triple(web, { t: String -> web = t }, "Web y app (%)"),
            Triple(taquilla, { t: String -> taquilla = t }, "Taquilla (%)"),
            Triple(socios, { t: String -> socios = t }, "Socios por API (%)"),
        )) {
            CampoBT(
                valor, { alCambiar(it.filter { ch -> ch.isDigit() }.take(3)) }, etiqueta,
                teclado = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Next),
                relleno = false,
            )
        }
        Texto(
            "Suman ${c.total} %",
            peso = FontWeight.SemiBold,
            color = if (c.suma100) piel.exito else if (intento) piel.peligro else piel.tintaSuave,
        )
        error?.let { Texto(it, tam = 14.sp, color = piel.peligro) }
    }
}
