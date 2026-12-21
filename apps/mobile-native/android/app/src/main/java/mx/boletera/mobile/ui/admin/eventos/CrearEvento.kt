package mx.boletera.mobile.ui.admin.eventos

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.speech.RecognizerIntent
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.Saver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.AdminEventosApi
import mx.boletera.mobile.data.BorradorDeEvento
import mx.boletera.mobile.data.CampoDelBorrador
import mx.boletera.mobile.data.FaltaDelBorrador
import mx.boletera.mobile.data.FechaLocal
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.borradorEnBlanco
import mx.boletera.mobile.data.creacionTieneCambios
import mx.boletera.mobile.data.cuerpoParaCrear
import mx.boletera.mobile.data.etiquetaDeCategoria
import mx.boletera.mobile.data.parseBorrador
import mx.boletera.mobile.data.pasoDeLaFalta
import mx.boletera.mobile.data.revisarBorrador
import mx.boletera.mobile.data.sePuedePedirBorrador
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.admin.AccionEnHoja
import mx.boletera.mobile.ui.admin.AvisoAmbar
import mx.boletera.mobile.ui.admin.Carta
import mx.boletera.mobile.ui.admin.Cifra
import mx.boletera.mobile.ui.admin.Divisor
import mx.boletera.mobile.ui.admin.EstadoCarga
import mx.boletera.mobile.ui.admin.FilaDato
import mx.boletera.mobile.ui.admin.MensajesDeAccion
import mx.boletera.mobile.ui.admin.MoradoEventos
import mx.boletera.mobile.ui.admin.PosterDeEvento
import mx.boletera.mobile.ui.admin.Texto
import mx.boletera.mobile.ui.admin.rememberAccionEnHoja
import mx.boletera.mobile.ui.admin.rememberCarga
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.ConfirmacionBT
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.Radio
import mx.boletera.mobile.ui.v4.V4Dim
import mx.boletera.mobile.ui.v4.V4BarraAdmin

private enum class RutaDeCreacion { ELEGIR, IA, REVISAR, MANUAL, LISTO }

private val PASOS_A_MANO = listOf("Datos", "Fecha y recinto", "Zonas y precios", "Revisar y crear")

private const val EJEMPLO_PARA_IA = "Concierto de Los Ángeles Azules el 14 de marzo a las 8 pm en el Auditorio Citibanamex, general $650 y VIP $1,800"

/** El borrador viaja como el cuerpo que se manda al crear: así sobrevive a girar el teléfono a medio llenar. */
private val SaverDeBorrador = Saver<BorradorDeEvento, String>(
    save = { cuerpoParaCrear(it).toString() },
    restore = { texto -> runCatching { parseBorrador(texto) }.getOrNull() },
)

/** El dictado del teléfono en español de México; devuelve la función que se llama al tocar el micrófono. */
@Composable
private fun rememberDictadoDeEvento(alTexto: (String) -> Unit, alNoHaber: () -> Unit): () -> Unit {
    val lanzador = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        if (r.resultCode == Activity.RESULT_OK) {
            val dicho = r.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull()?.trim().orEmpty()
            if (dicho.isNotEmpty()) alTexto(dicho)
        }
    }
    return {
        val intento = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE, "es-MX")
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, "es-MX")
            putExtra(RecognizerIntent.EXTRA_PROMPT, "Cuéntame el evento")
            putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
        }
        try {
            lanzador.launch(intento)
        } catch (_: ActivityNotFoundException) {
            alNoHaber()
        } catch (_: SecurityException) {
            alNoHaber()
        }
    }
}

/**
 * Crear un evento a pantalla completa. Dos caminos: «Con IA» (una frase, dictada o escrita, y opcionalmente el cartel; la IA arma el
 * borrador y se revisa en tarjetas) y «Paso a paso» (cuatro pasos cortos). Los dos terminan en el mismo borrador y crean el
 * evento igual; queda como BORRADOR, nada se publica solo. Al crear se ofrece publicar, rehacer el arte o editar.
 */
@Composable
internal fun CrearEventoPantalla(
    api: AdminEventosApi,
    alSinSesion: () -> Unit,
    alCerrar: () -> Unit,
    alCambiar: () -> Unit,
    alVerEvento: (String) -> Unit,
    alEditarEvento: (String, SeccionDeEdicion?) -> Unit,
    onAbrirRecintos: (() -> Unit)? = null,
    /** Sube cada vez que se vuelve de Recintos: la lista de recintos (y si ya tienen mapa) se lee otra vez. */
    refrescoDeRecintos: Int = 0,
) {
    val piel = LocalPiel.current
    val alcance = rememberCoroutineScope()
    var ruta by rememberSaveable { mutableStateOf(RutaDeCreacion.ELEGIR) }
    var borrador by rememberSaveable(stateSaver = SaverDeBorrador) { mutableStateOf(borradorEnBlanco(System.currentTimeMillis())) }
    var textoIa by rememberSaveable { mutableStateOf("") }
    var pasoAMano by rememberSaveable { mutableIntStateOf(0) }
    var mostrarFaltas by rememberSaveable { mutableStateOf(false) }
    var creadoId by rememberSaveable { mutableStateOf("") }
    var creadoFunciones by rememberSaveable { mutableIntStateOf(1) }
    var creadoAvisos by rememberSaveable { mutableStateOf("") }
    var cartel by remember { mutableStateOf<FotoElegida?>(null) }
    var leyendoCartel by remember { mutableStateOf(false) }
    var avisoLocal by remember { mutableStateOf<String?>(null) }
    // Qué pregunta está abierta: salir con lo escrito, o pedirle otra vez a la IA sobre un borrador ya corregido a mano.
    var confirmar by rememberSaveable { mutableStateOf(Confirmar.NINGUNA) }
    // Se corrigió el borrador que armó la IA: volver a armarlo lo reemplazaría.
    var corregidoTrasLaIa by rememberSaveable { mutableStateOf(false) }
    val scroll = rememberScrollState()

    val recintos = rememberCarga("recintos", 0L, alSinSesion) { api.recintos() }
    LaunchedEffect(refrescoDeRecintos) { if (refrescoDeRecintos > 0) recintos.cargar() }
    val listaDeRecintos = (recintos.estado as? EstadoCarga.Listo)?.dato.orEmpty()
    val recintoElegido = listaDeRecintos.firstOrNull { it.id == borrador.recintoId }
    val ahoraLocal = FechaLocal.ahoraEn(System.currentTimeMillis(), recintoElegido?.zonaHoraria)
    val faltas = revisarBorrador(borrador, listaDeRecintos, ahoraLocal)

    val accionIa = rememberAccionEnHoja(alSinSesion, "ia")
    val accionCrear = rememberAccionEnHoja(alSinSesion, "crear")

    val dictar = rememberDictadoDeEvento(
        alTexto = { dicho -> textoIa = if (textoIa.isBlank()) dicho else "${textoIa.trim()} $dicho" },
        alNoHaber = { avisoLocal = "Tu teléfono no trae dictado por voz. Escribe la frase." },
    )
    val elegirCartel = rememberSelectorDeFoto(
        alEmpezar = { leyendoCartel = true; avisoLocal = null },
        alElegir = { foto ->
            leyendoCartel = false
            if (foto == null) avisoLocal = "No pude leer esa imagen. Prueba con otra (JPG, PNG o WebP)." else cartel = foto
        },
    )

    fun atras() {
        when (ruta) {
            RutaDeCreacion.ELEGIR ->
                if (creacionTieneCambios(borrador, textoIa, cartel != null)) confirmar = Confirmar.SALIR else alCerrar()
            RutaDeCreacion.IA -> ruta = RutaDeCreacion.ELEGIR
            RutaDeCreacion.REVISAR -> { ruta = RutaDeCreacion.IA; mostrarFaltas = false }
            RutaDeCreacion.MANUAL -> if (pasoAMano > 0) { pasoAMano -= 1; mostrarFaltas = false } else ruta = RutaDeCreacion.ELEGIR
            RutaDeCreacion.LISTO -> alCerrar()
        }
    }
    // Mientras la IA o el alta trabajan, «atrás» no hace nada: salir a medias dejaría el evento creado sin que se vea.
    BackHandler { if (!accionCrear.trabajando && !accionIa.trabajando) atras() }

    fun armarConIa(yaConfirmado: Boolean = false) {
        if (!sePuedePedirBorrador(textoIa, cartel != null)) {
            avisoLocal = "Escribe o dicta una frase, o sube el cartel."
            return
        }
        if (corregidoTrasLaIa && !yaConfirmado) {
            confirmar = Confirmar.REEMPLAZAR
            return
        }
        avisoLocal = null
        alcance.launch {
            accionIa.correr {
                val b = api.borradorConIa(textoIa, cartel?.imagen)
                borrador = if (b.zonas.isEmpty()) b.copy(zonas = borradorEnBlanco(System.currentTimeMillis()).zonas) else b
                corregidoTrasLaIa = false
                mostrarFaltas = false
                ruta = RutaDeCreacion.REVISAR
            }
        }
    }

    fun crear() {
        alcance.launch {
            accionCrear.correr {
                val creado = api.crear(borrador, cartel?.imagen)
                creadoId = creado.id
                creadoFunciones = creado.funciones
                creadoAvisos = creado.avisos.joinToString("\n")
                ruta = RutaDeCreacion.LISTO
                alCambiar()
            }
        }
    }

    /** Dice las faltas de lo que se ve y sube a la primera; si no hay ninguna, sigue. */
    fun seguirSiHayLugar(faltasDeAqui: List<FaltaDelBorrador>, seguir: () -> Unit) {
        if (faltasDeAqui.isEmpty()) {
            mostrarFaltas = false
            seguir()
        } else {
            mostrarFaltas = true
            alcance.launch { scroll.animateScrollTo(0) }
        }
    }

    Column(Modifier.fillMaxSize().background(piel.fondo)) {
        when (ruta) {
            RutaDeCreacion.ELEGIR -> PantallaElegirRuta(
                alAtras = ::atras,
                alIa = { ruta = RutaDeCreacion.IA },
                alAMano = { pasoAMano = 0; mostrarFaltas = false; ruta = RutaDeCreacion.MANUAL },
            )

            RutaDeCreacion.IA -> PantallaPedirBorrador(
                texto = textoIa,
                onTexto = { textoIa = it },
                cartel = cartel,
                leyendoCartel = leyendoCartel,
                onCartel = elegirCartel,
                onQuitarCartel = { cartel = null },
                onDictar = dictar,
                accion = accionIa,
                aviso = avisoLocal,
                alAtras = ::atras,
                alArmar = { armarConIa() },
            )

            RutaDeCreacion.REVISAR -> {
                val visibles = if (mostrarFaltas) faltas else emptyList()
                PantallaConPie(
                    titulo = "Revisa el borrador",
                    subtitulo = if (borrador.origen == "ia") "Lo armó la IA: corrige lo que haga falta." else null,
                    alAtras = ::atras,
                    scroll = scroll,
                    pie = {
                        MensajesDeAccion(accionCrear)
                        if (mostrarFaltas && faltas.isNotEmpty()) {
                            Texto(
                                (if (faltas.size == 1) "Falta 1 cosa" else "Faltan ${faltas.size} cosas") + " para crearlo. Están marcadas en rojo.",
                                tam = 14.sp, color = piel.peligro, peso = FontWeight.SemiBold,
                            )
                        }
                        BotonBT(
                            "Crear evento",
                            { seguirSiHayLugar(faltas) { crear() } },
                            cargando = accionCrear.trabajando,
                            icono = Ph.Check,
                        )
                    },
                ) {
                    ResumenDeFaltas(visibles)
                    AvisosDeLaIa(borrador.avisos)
                    val corregir: (BorradorDeEvento) -> Unit = { borrador = it; corregidoTrasLaIa = true }
                    TarjetaDatosDelBorrador(borrador, corregir, faltas, mostrarFaltas)
                    TarjetaFechaYRecinto(borrador, corregir, faltas, mostrarFaltas, recintos, onAbrirRecintos)
                    TarjetaZonasDelBorrador(borrador, corregir, faltas, mostrarFaltas, recintoElegido?.aforo ?: 0)
                    TarjetaExtrasDelBorrador(borrador, corregir, faltas, mostrarFaltas, recintos)
                    NotaDeBorrador(conCartel = cartel != null)
                }
            }

            RutaDeCreacion.MANUAL -> {
                val deEstePaso = faltas.filter { if (it.campo == CampoDelBorrador.FUNCIONES) pasoAMano == PASOS_A_MANO.lastIndex else pasoDeLaFalta(it.campo) == pasoAMano }
                val ultimo = pasoAMano == PASOS_A_MANO.lastIndex
                PantallaConPie(
                    titulo = PASOS_A_MANO[pasoAMano],
                    subtitulo = "Paso ${pasoAMano + 1} de ${PASOS_A_MANO.size}",
                    alAtras = ::atras,
                    scroll = scroll,
                    arriba = { BarraDePasos(pasoAMano, PASOS_A_MANO.size) },
                    pie = {
                        MensajesDeAccion(accionCrear)
                        if (mostrarFaltas && deEstePaso.isNotEmpty()) {
                            Texto(deEstePaso.first().mensaje, tam = 14.sp, color = piel.peligro, peso = FontWeight.SemiBold)
                        }
                        BotonBT(
                            if (ultimo) "Crear evento" else "Siguiente",
                            {
                                if (ultimo) {
                                    // El último paso revisa todo: si algo falta, lleva al paso donde se arregla.
                                    val primera = faltas.filter { it.campo != CampoDelBorrador.FUNCIONES }.minByOrNull { pasoDeLaFalta(it.campo) }
                                    when {
                                        primera != null -> { pasoAMano = pasoDeLaFalta(primera.campo); mostrarFaltas = true }
                                        faltas.isNotEmpty() -> { mostrarFaltas = true; alcance.launch { scroll.animateScrollTo(0) } }
                                        else -> crear()
                                    }
                                } else {
                                    seguirSiHayLugar(deEstePaso) { pasoAMano += 1; alcance.launch { scroll.scrollTo(0) } }
                                }
                            },
                            cargando = accionCrear.trabajando,
                            icono = if (ultimo) Ph.Check else null,
                        )
                    },
                ) {
                    when (pasoAMano) {
                        0 -> TarjetaDatosDelBorrador(borrador, { borrador = it }, faltas, mostrarFaltas)
                        1 -> TarjetaFechaYRecinto(borrador, { borrador = it }, faltas, mostrarFaltas, recintos, onAbrirRecintos)
                        2 -> TarjetaZonasDelBorrador(borrador, { borrador = it }, faltas, mostrarFaltas, recintoElegido?.aforo ?: 0)
                        else -> {
                            ResumenDeFaltas(if (mostrarFaltas) faltas else emptyList())
                            ResumenDelBorrador(borrador, recintoElegido?.nombre)
                            TarjetaExtrasDelBorrador(borrador, { borrador = it }, faltas, mostrarFaltas, recintos)
                            NotaDeBorrador(conCartel = false)
                        }
                    }
                }
            }

            RutaDeCreacion.LISTO -> PantallaEventoCreado(
                api = api,
                id = creadoId,
                funciones = creadoFunciones,
                avisos = creadoAvisos.lines().filter { it.isNotBlank() },
                alSinSesion = alSinSesion,
                alCambiar = alCambiar,
                alPublicar = { alEditarEvento(creadoId, SeccionDeEdicion.PUBLICAR) },
                alEditar = { alEditarEvento(creadoId, null) },
                alVer = { alVerEvento(creadoId) },
                alOtro = {
                    borrador = borradorEnBlanco(System.currentTimeMillis())
                    textoIa = ""
                    cartel = null
                    pasoAMano = 0
                    mostrarFaltas = false
                    corregidoTrasLaIa = false
                    creadoId = ""
                    ruta = RutaDeCreacion.ELEGIR
                },
                alCerrar = alCerrar,
            )
        }
    }

    when (confirmar) {
        Confirmar.NINGUNA -> Unit
        Confirmar.SALIR -> ConfirmacionBT(
            titulo = "¿Salir sin crear el evento?",
            mensaje = "Lo que ya escribiste o subiste se pierde. Si solo quieres revisar algo, vuelve y sigue donde ibas.",
            textoAccion = "Descartar y salir",
            onConfirmar = { confirmar = Confirmar.NINGUNA; alCerrar() },
            onCancelar = { confirmar = Confirmar.NINGUNA },
            peligro = true,
            textoCancelar = "Seguir editando",
        )
        Confirmar.REEMPLAZAR -> ConfirmacionBT(
            titulo = "¿Armarlo otra vez con la IA?",
            mensaje = "Corregiste el borrador. Si la IA lo arma de nuevo, tus correcciones se reemplazan por lo que ella entienda.",
            textoAccion = "Reemplazar mis correcciones",
            onConfirmar = { confirmar = Confirmar.NINGUNA; armarConIa(yaConfirmado = true) },
            onCancelar = { confirmar = Confirmar.NINGUNA },
            peligro = true,
            textoCancelar = "Conservar mi borrador",
        )
    }
}

/** La pregunta abierta en «Crear evento»; `rememberSaveable` la guarda con su nombre. */
private enum class Confirmar { NINGUNA, SALIR, REEMPLAZAR }

// ───────────────────────── Estructura de una pantalla con pie ─────────────────────────

@Composable
private fun PantallaConPie(
    titulo: String,
    subtitulo: String?,
    alAtras: () -> Unit,
    scroll: ScrollState,
    pie: @Composable ColumnScope.() -> Unit,
    arriba: (@Composable () -> Unit)? = null,
    contenido: @Composable ColumnScope.() -> Unit,
) {
    Column(Modifier.fillMaxSize()) {
        V4BarraAdmin(titulo, subtitulo = subtitulo, onAtras = alAtras)
        arriba?.invoke()
        Column(
            Modifier
                .weight(1f)
                .fillMaxWidth()
                .verticalScroll(scroll)
                .padding(horizontal = V4Dim.Pad, vertical = Esp.S),
            verticalArrangement = Arrangement.spacedBy(Esp.M),
            content = contenido,
        )
        PieFijo(Modifier, contenido = pie)
    }
}

/** Cuatro rayitas que dicen en qué paso vas: las hechas en acento, las que faltan en gris. */
@Composable
private fun BarraDePasos(actual: Int, total: Int) {
    val piel = LocalPiel.current
    Row(
        Modifier.fillMaxWidth().padding(horizontal = V4Dim.Pad, vertical = Esp.S),
        horizontalArrangement = Arrangement.spacedBy(Esp.S),
    ) {
        repeat(total) { i ->
            Box(
                Modifier
                    .weight(1f)
                    .height(4.dp)
                    .clip(RoundedCornerShape(2.dp))
                    .background(if (i <= actual) piel.acento else piel.borde),
            )
        }
    }
}

/** Arriba de la revisión: lo que falta, en una sola tarjeta roja, para no tener que buscarlo campo por campo. */
@Composable
private fun ResumenDeFaltas(faltas: List<FaltaDelBorrador>) {
    if (faltas.isEmpty()) return
    val piel = LocalPiel.current
    Carta {
        Texto(
            if (faltas.size == 1) "Falta 1 cosa" else "Faltan ${faltas.size} cosas",
            tam = 16.sp, peso = FontWeight.SemiBold, color = piel.peligro,
        )
        Spacer(Modifier.height(Esp.S))
        faltas.forEach { Texto("• ${it.mensaje}", tam = 14.sp, color = piel.tinta) }
    }
}

@Composable
private fun NotaDeBorrador(conCartel: Boolean) {
    val piel = LocalPiel.current
    Texto(
        if (conCartel) "El evento se crea como borrador y tu cartel queda como su arte. Nadie lo ve hasta que lo publiques."
        else "El evento se crea como borrador: nadie lo ve hasta que lo publiques.",
        tam = 14.sp,
        color = piel.tintaSuave,
    )
}

// ───────────────────────── Elegir el camino ─────────────────────────

@Composable
private fun PantallaElegirRuta(alAtras: () -> Unit, alIa: () -> Unit, alAMano: () -> Unit) {
    Column(Modifier.fillMaxSize()) {
        V4BarraAdmin("Crear evento", subtitulo = "¿Cómo lo quieres armar?", onAtras = alAtras)
        Column(
            Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = V4Dim.Pad, vertical = Esp.S),
            verticalArrangement = Arrangement.spacedBy(Esp.M),
        ) {
            TarjetaDeRuta(
                icono = Ph.Sparkle,
                titulo = "Con IA",
                frase = "Escribe o dicta el evento en una frase, o sube el cartel. La IA arma el borrador y tú solo lo revisas.",
                etiqueta = "Lo más rápido",
                alToque = alIa,
            )
            TarjetaDeRuta(
                icono = Ph.ListBullets,
                titulo = "Paso a paso",
                frase = "Cuatro pasos cortos: datos, fecha y recinto, zonas y precios, y listo.",
                etiqueta = null,
                alToque = alAMano,
            )
        }
    }
}

@Composable
private fun TarjetaDeRuta(icono: ImageVector, titulo: String, frase: String, etiqueta: String?, alToque: () -> Unit) {
    val piel = LocalPiel.current
    Carta(Modifier.clickable(role = Role.Button, onClick = alToque)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Esp.M)) {
            Box(
                Modifier.size(48.dp).background(MoradoEventos.copy(alpha = 0.14f), RoundedCornerShape(Radio.Campo)),
                contentAlignment = Alignment.Center,
            ) { Icon(icono, contentDescription = null, tint = MoradoEventos, modifier = Modifier.size(26.dp)) }
            Column(Modifier.weight(1f)) {
                Cifra(titulo, 24.sp, piel.tinta, peso = FontWeight.SemiBold)
                if (etiqueta != null) Texto(etiqueta, tam = 14.sp, color = MoradoEventos, peso = FontWeight.SemiBold)
            }
            Icon(Ph.CaretRight, contentDescription = null, tint = piel.tintaSuave, modifier = Modifier.size(22.dp))
        }
        Spacer(Modifier.height(Esp.S))
        Texto(frase, color = piel.tintaSuave)
    }
}

// ───────────────────────── Con IA: pedir el borrador ─────────────────────────

@Composable
private fun PantallaPedirBorrador(
    texto: String,
    onTexto: (String) -> Unit,
    cartel: FotoElegida?,
    leyendoCartel: Boolean,
    onCartel: () -> Unit,
    onQuitarCartel: () -> Unit,
    onDictar: () -> Unit,
    accion: AccionEnHoja,
    aviso: String?,
    alAtras: () -> Unit,
    alArmar: () -> Unit,
) {
    val piel = LocalPiel.current
    Column(Modifier.fillMaxSize()) {
        V4BarraAdmin("Crear con IA", subtitulo = "Cuéntame el evento", onAtras = alAtras)
        Column(
            Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = V4Dim.Pad, vertical = Esp.S),
            verticalArrangement = Arrangement.spacedBy(Esp.M),
        ) {
            CampoDeTextoLargo(
                valor = texto,
                onCambio = onTexto,
                etiqueta = "Tu frase",
                lineasMinimas = 5,
                lineasMaximas = 12,
                maximoDeLetras = 6000,
                ayuda = "Di el artista o el nombre, el día, el recinto y los precios. Lo que no digas lo pregunto después.",
            )
            Row(horizontalArrangement = Arrangement.spacedBy(Esp.S)) {
                BotonBT("Dictar", onDictar, Modifier.weight(1f), estilo = EstiloBoton.Secundario, icono = Ph.Microphone, habilitado = !accion.trabajando)
                BotonBT(
                    if (leyendoCartel) "Preparando…" else if (cartel == null) "Subir cartel" else "Cambiar cartel",
                    onCartel,
                    Modifier.weight(1f),
                    estilo = EstiloBoton.Secundario,
                    icono = Ph.CloudArrowUp,
                    habilitado = !accion.trabajando && !leyendoCartel,
                )
            }
            if (cartel != null) {
                Carta {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Esp.M)) {
                        cartel.miniatura?.let {
                            Image(it, contentDescription = "Tu cartel", contentScale = ContentScale.Crop, modifier = Modifier.size(72.dp).clip(RoundedCornerShape(Radio.Campo)))
                        }
                        Column(Modifier.weight(1f)) {
                            Texto("Cartel listo", peso = FontWeight.SemiBold)
                            Texto("La IA lo lee y queda como el arte del evento.", tam = 14.sp, color = piel.tintaSuave)
                        }
                        BotonBT("Quitar", onQuitarCartel, estilo = EstiloBoton.Texto, anchoCompleto = false)
                    }
                }
            }
            if (texto.isBlank()) {
                BotonBT("Probar con un ejemplo", { onTexto(EJEMPLO_PARA_IA) }, estilo = EstiloBoton.Texto, anchoCompleto = false)
            }
            if (accion.trabajando) {
                Carta {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Esp.M)) {
                        CircularProgressIndicator(color = piel.acento, strokeWidth = 3.dp, modifier = Modifier.size(28.dp))
                        Column {
                            Texto("Armando tu borrador…", peso = FontWeight.SemiBold)
                            Texto("La IA tarda entre 10 y 20 segundos. No cierres esta pantalla.", tam = 14.sp, color = piel.tintaSuave)
                        }
                    }
                }
            }
            aviso?.let { AvisoAmbar(it) }
        }
        PieFijo(Modifier) {
            MensajesDeAccion(accion)
            BotonBT("Armar borrador", alArmar, cargando = accion.trabajando, habilitado = !leyendoCartel, icono = Ph.Sparkle)
        }
    }
}

// ───────────────────────── Resumen y evento creado ─────────────────────────

@Composable
private fun ResumenDelBorrador(b: BorradorDeEvento, recinto: String?) {
    val piel = LocalPiel.current
    Carta {
        Texto("Así queda", tam = 14.sp, color = piel.tintaSuave)
        Cifra(b.titulo.ifBlank { "Sin título" }, 24.sp, piel.tinta, maxLineas = 3, peso = FontWeight.SemiBold)
        Texto(
            listOf(etiquetaDeCategoria(b.categoria), FechaLocal.etiqueta(b.inicio).ifBlank { "Sin fecha" }).joinToString(" · "),
            color = piel.tintaSuave,
        )
        Texto(recinto ?: "Sin recinto", color = piel.tintaSuave)
        Spacer(Modifier.height(Esp.S))
        Divisor()
        b.zonas.forEach { z ->
            FilaDato(
                z.nombre.ifBlank { "Sin nombre" },
                (if (z.precio > 0) FormatoEquipo.pesos(z.precio) else "Sin precio") + " · " + (z.cupo?.let { FormatoEquipo.entero(it) } ?: "sin cupo"),
            )
        }
        Divisor()
        FilaDato("Cupo total", FormatoEquipo.entero(b.cupoTotal), fuerte = true)
    }
}

@Composable
private fun PantallaEventoCreado(
    api: AdminEventosApi,
    id: String,
    funciones: Int,
    avisos: List<String>,
    alSinSesion: () -> Unit,
    alCambiar: () -> Unit,
    alPublicar: () -> Unit,
    alEditar: () -> Unit,
    alVer: () -> Unit,
    alOtro: () -> Unit,
    alCerrar: () -> Unit,
) {
    val piel = LocalPiel.current
    val alcance = rememberCoroutineScope()
    val evento = rememberCarga("creado-$id", 0L, alSinSesion) { api.evento(id) }
    var arte by remember { mutableStateOf(false) }
    val ev = (evento.estado as? EstadoCarga.Listo)?.dato
    Column(Modifier.fillMaxSize()) {
        V4BarraAdmin("Evento creado", subtitulo = "Quedó como borrador", onAtras = alCerrar)
        Column(
            Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = V4Dim.Pad, vertical = Esp.S),
            verticalArrangement = Arrangement.spacedBy(Esp.M),
        ) {
            Carta {
                Row(horizontalArrangement = Arrangement.spacedBy(Esp.M)) {
                    PosterDeEvento(url = ev?.imagen, titulo = ev?.titulo.orEmpty(), empieza = ev?.inicioIso, ancho = 112.dp)
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(Esp.Mini)) {
                        Cifra(ev?.titulo ?: "Tu evento", 24.sp, piel.tinta, maxLineas = 4, peso = FontWeight.SemiBold)
                        ev?.let { Texto(FechaLocal.etiqueta(it.inicioLocal), color = piel.tintaSuave) }
                        ev?.let { Texto(it.recintoNombre, tam = 14.sp, color = piel.tintaSuave, maxLineas = 2) }
                        if (funciones > 1) Texto("Se crearon $funciones funciones.", tam = 14.sp, color = piel.exito, peso = FontWeight.SemiBold)
                    }
                }
            }
            avisos.forEach { AvisoAmbar(it) }
            Texto("Falta publicarlo para que la gente lo vea y compre. Antes reviso que no falte nada.", color = piel.tintaSuave)
        }
        PieFijo(Modifier) {
            BotonBT("Publicar", alPublicar, icono = Ph.Broadcast)
            Row(horizontalArrangement = Arrangement.spacedBy(Esp.S)) {
                BotonBT("Arte", { arte = true }, Modifier.weight(1f), estilo = EstiloBoton.Secundario, icono = Ph.Sparkle)
                BotonBT("Editar", alEditar, Modifier.weight(1f), estilo = EstiloBoton.Secundario, icono = Ph.Gear)
            }
            Row(horizontalArrangement = Arrangement.spacedBy(Esp.S)) {
                BotonBT("Ver evento", alVer, Modifier.weight(1f), estilo = EstiloBoton.Texto)
                BotonBT("Crear otro", alOtro, Modifier.weight(1f), estilo = EstiloBoton.Texto)
            }
        }
    }
    if (arte) HojaDePoster(api, id, alSinSesion, alCambiar = { alcance.launch { evento.cargar() }; alCambiar() }, onCerrar = { arte = false })
}
