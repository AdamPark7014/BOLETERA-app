package mx.boletera.mobile.ui.admin.eventos

import mx.boletera.mobile.data.Aparato
import mx.boletera.mobile.ui.comun.TextoQueSeEncoge
import mx.boletera.mobile.ui.v4.v4Desplazable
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
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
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
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.AdminEventosApi
import mx.boletera.mobile.data.AdminFechaZona
import mx.boletera.mobile.data.BorradorDeEvento
import mx.boletera.mobile.data.CampoDelBorrador
import mx.boletera.mobile.data.EstadoDelArte
import mx.boletera.mobile.data.FaltaDelBorrador
import mx.boletera.mobile.data.FechaLocal
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.RecintoOpcion
import mx.boletera.mobile.data.UsoArte
import mx.boletera.mobile.data.borradorEnBlanco
import mx.boletera.mobile.data.creacionTieneCambios
import mx.boletera.mobile.data.cuerpoParaCrear
import mx.boletera.mobile.data.estadoDelArteDelBorrador
import mx.boletera.mobile.data.etiquetaDeCategoria
import mx.boletera.mobile.data.etiquetaDelEstadoDelMapa
import mx.boletera.mobile.data.parseBorrador
import mx.boletera.mobile.data.pasoDeLaFalta
import mx.boletera.mobile.data.resumenDeZonasCreadas
import mx.boletera.mobile.data.revisarBorrador
import mx.boletera.mobile.data.sePuedePedirBorrador
import mx.boletera.mobile.data.textoDeCupoDeZona
import mx.boletera.mobile.data.textoDePrecioDeZona
import mx.boletera.mobile.data.textoDeTamanosDeArte
import mx.boletera.mobile.data.LecturaDelPlano
import mx.boletera.mobile.data.conZonasDelPlano
import mx.boletera.mobile.data.gruposDePrecio
import mx.boletera.mobile.data.preciosPorPlano
import mx.boletera.mobile.ui.admin.AccionEnHoja
import mx.boletera.mobile.ui.admin.EstadoCarga
import mx.boletera.mobile.ui.admin.rememberAccionEnHoja
import mx.boletera.mobile.ui.admin.rememberCarga
import mx.boletera.mobile.ui.comun.ConfirmacionBT
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.v4.LocalV4
import mx.boletera.mobile.ui.v4.LocalV4Tinte
import mx.boletera.mobile.ui.v4.V4AdminGl
import mx.boletera.mobile.ui.v4.V4AvisoDeCrear
import mx.boletera.mobile.ui.v4.V4BarraAdmin
import mx.boletera.mobile.ui.v4.V4Boton
import mx.boletera.mobile.ui.v4.V4BotonConVector
import mx.boletera.mobile.ui.v4.V4CampoForm
import mx.boletera.mobile.ui.v4.V4Dim
import mx.boletera.mobile.ui.v4.V4Esqueleto
import mx.boletera.mobile.ui.v4.V4EstiloBoton
import mx.boletera.mobile.ui.v4.V4Gl
import mx.boletera.mobile.ui.v4.V4ImagenEvento
import mx.boletera.mobile.ui.v4.V4Icono
import mx.boletera.mobile.ui.v4.V4IconoModulo
import mx.boletera.mobile.ui.v4.V4IconoVector
import mx.boletera.mobile.ui.v4.V4Insignia
import mx.boletera.mobile.ui.v4.V4Letra
import mx.boletera.mobile.ui.v4.V4Linea
import mx.boletera.mobile.ui.v4.V4Negro
import mx.boletera.mobile.ui.v4.V4Oro
import mx.boletera.mobile.ui.v4.v4AcentoDelModulo
import mx.boletera.mobile.ui.v4.V4PieDeCrear
import mx.boletera.mobile.ui.v4.V4ProgresoDePasos
import mx.boletera.mobile.ui.v4.V4Tarjeta
import mx.boletera.mobile.ui.v4.V4TarjetaDeFormulario
import mx.boletera.mobile.ui.v4.V4Tema
import mx.boletera.mobile.ui.v4.V4Tono
import mx.boletera.mobile.ui.v4.v4Sombra
import mx.boletera.mobile.ui.v4.V4PildoraDeOrigen
import mx.boletera.mobile.ui.v4.V4Renglones
import mx.boletera.mobile.ui.v4.sinPuntoAlInicio

private enum class RutaDeCreacion { ELEGIR, IA, REVISAR, MANUAL, LISTO }

/** Los tres atajos de la tarjeta «Con IA»: cada uno lleva directo a lo que dice (teclado, dictado o selector de cartel). */
private enum class AtajoIa { ESCRIBIR, DICTAR, CARTEL }

private val PASOS_A_MANO = listOf("Datos", "Fecha y recinto", "Zonas y precios", "Revisar y crear")

private const val EJEMPLO_PARA_IA = "Concierto de Los Ángeles Azules el 14 de marzo a las 8 pm en el Auditorio Citibanamex, general $650 y VIP $1,800"

/** Desde este ancho de panel (dp) la revisión del borrador va en dos columnas (tableta, teléfono acostado). */
private val ANCHO_DOS_COLUMNAS = 720.dp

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
 * Crear un evento a pantalla completa, en el sistema v4 (maquetas 110 a 121 y 136). Dos caminos: «Con IA» (una frase, dictada o
 * escrita, y opcionalmente el cartel; la IA arma el borrador y se revisa en tarjetas) y «Paso a paso» (cuatro pasos cortos). Los
 * dos terminan en el mismo borrador y crean el evento igual; queda como BORRADOR, nada se publica solo. Al crear se ofrece publicar,
 * rehacer el arte o editar. En tableta o teléfono acostado la revisión va en dos columnas.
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
    var enfocarFrase by remember { mutableStateOf(false) }
    // Qué pregunta está abierta: salir con lo escrito, o pedirle otra vez a la IA sobre un borrador ya corregido a mano.
    var confirmar by rememberSaveable { mutableStateOf(Confirmar.NINGUNA) }
    // Se corrigió el borrador que armó la IA: volver a armarlo lo reemplazaría.
    var corregidoTrasLaIa by rememberSaveable { mutableStateOf(false) }
    val scroll = rememberScrollState()
    val bajo = LocalConfiguration.current.screenHeightDp < 480

    val recintos = rememberCarga("recintos", 0L, alSinSesion) { api.recintos() }
    LaunchedEffect(refrescoDeRecintos) { if (refrescoDeRecintos > 0) recintos.cargar() }
    val listaDeRecintos = (recintos.estado as? EstadoCarga.Listo)?.dato.orEmpty()
    val recintoElegido = listaDeRecintos.firstOrNull { it.id == borrador.recintoId }
    val ahoraLocal = FechaLocal.ahoraEn(System.currentTimeMillis(), recintoElegido?.zonaHoraria)
    // Un recinto con plano: sus zonas salen del plano y aquí solo se les pone precio.
    val conPlano = recintoElegido?.tieneMapa == true
    val plano = rememberCarga("plano-${borrador.recintoId}-$conPlano-$refrescoDeRecintos", 0L, alSinSesion) {
        if (conPlano) api.planoParaPrecios(borrador.recintoId) else null
    }
    val planoLeido = (plano.estado as? EstadoCarga.Listo)?.dato
    val lecturaDelPlano = when {
        !conPlano -> LecturaDelPlano.SIN_PLANO
        plano.estado is EstadoCarga.Listo -> LecturaDelPlano.LISTO
        plano.estado is EstadoCarga.Fallo -> LecturaDelPlano.FALLO
        else -> LecturaDelPlano.LEYENDO
    }
    LaunchedEffect(lecturaDelPlano, planoLeido, borrador.recintoId, borrador.zonas.map { it.seccion }) {
        val sinRecintoConPlano = recintoElegido != null && lecturaDelPlano == LecturaDelPlano.SIN_PLANO
        if (lecturaDelPlano == LecturaDelPlano.LISTO || sinRecintoConPlano) borrador = conZonasDelPlano(borrador, planoLeido)
    }
    val faltas = revisarBorrador(borrador, listaDeRecintos, ahoraLocal, lecturaDelPlano)
    val releerPlano: () -> Unit = { alcance.launch { plano.cargar() } }

    val accionIa = rememberAccionEnHoja(alSinSesion, "ia")
    val accionCrear = rememberAccionEnHoja(alSinSesion, "crear")

    val dictar = rememberDictadoDeEvento(
        alTexto = { dicho -> textoIa = if (textoIa.isBlank()) dicho else "${textoIa.trim()} $dicho" },
        alNoHaber = { avisoLocal = "Tu ${Aparato.nombre} no trae dictado por voz. Escribe la frase." },
    )
    val elegirCartel = rememberSelectorDeFoto(
        alEmpezar = { leyendoCartel = true; avisoLocal = null },
        alElegir = { foto ->
            leyendoCartel = false
            if (foto == null) {
                avisoLocal = "No pude leer esa imagen. Prueba con otra (JPG, PNG o WebP)."
            } else {
                cartel = foto
                // El cartel nuevo manda sobre el arte que traía el borrador.
                borrador = borrador.copy(arte = null)
            }
        },
    )

    fun atras() {
        when (ruta) {
            RutaDeCreacion.ELEGIR ->
                if (creacionTieneCambios(borrador, textoIa, cartel != null)) confirmar = Confirmar.SALIR else alCerrar()
            RutaDeCreacion.IA -> { ruta = RutaDeCreacion.ELEGIR; enfocarFrase = false }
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

    V4Tema(columna = false) {
        BoxWithConstraints(Modifier.fillMaxSize()) {
            val ancho = maxWidth >= ANCHO_DOS_COLUMNAS
            when (ruta) {
                RutaDeCreacion.ELEGIR -> PantallaElegirRuta(
                    alAtras = ::atras,
                    alIa = { atajo ->
                        ruta = RutaDeCreacion.IA
                        enfocarFrase = atajo == AtajoIa.ESCRIBIR
                        when (atajo) {
                            AtajoIa.DICTAR -> dictar()
                            AtajoIa.CARTEL -> elegirCartel()
                            AtajoIa.ESCRIBIR -> Unit
                        }
                    },
                    alAMano = { pasoAMano = 0; mostrarFaltas = false; ruta = RutaDeCreacion.MANUAL },
                    ancho = ancho,
                    compacto = bajo,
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
                    enfocarAlEntrar = enfocarFrase,
                    compacto = bajo,
                )

                RutaDeCreacion.REVISAR -> {
                    val visibles = if (mostrarFaltas) faltas else emptyList()
                    val corregir: (BorradorDeEvento) -> Unit = { borrador = it; corregidoTrasLaIa = true }
                    PantallaConPie(
                        titulo = "Revisa el borrador",
                        subtitulo = if (borrador.origen == "ia") "Lo armó la IA: corrige lo que haga falta." else null,
                        alAtras = ::atras,
                        scroll = scroll,
                        compacto = bajo,
                        enFila = ancho,
                        anchoMaximo = if (ancho) null else V4Dim.AnchoLectura,
                        nota = if (cartel != null) {
                            "Tu cartel queda como su arte. Nadie lo ve hasta que lo publiques."
                        } else {
                            "Nadie lo ve hasta que lo publiques."
                        },
                        pie = {
                            MensajeDeAccion(accionCrear)
                            if (mostrarFaltas && faltas.isNotEmpty()) {
                                Text(
                                    if (faltas.size == 1) "Falta 1 cosa para crearlo. Está marcada en rojo." else "Faltan ${faltas.size} cosas para crearlo. Están marcadas en rojo.",
                                    color = LocalV4.current.bad,
                                    style = V4Letra.LabelStrong,
                                )
                            }
                            V4Boton(
                                "Crear evento",
                                { seguirSiHayLugar(faltas) { crear() } },
                                cargando = accionCrear.trabajando,
                                icono = V4Gl.Check,
                            )
                        },
                    ) {
                        val arte: @Composable () -> Unit = {
                            TarjetaDelArte(borrador, cartel, leyendoCartel, elegirCartel, ancho = ancho)
                        }
                        val datos: @Composable () -> Unit = {
                            TarjetaDatosDelBorrador(borrador, corregir, faltas, mostrarFaltas, conArtistas = true)
                        }
                        val fecha: @Composable () -> Unit = {
                            TarjetaFechaYRecinto(borrador, corregir, faltas, mostrarFaltas, recintos, onAbrirRecintos, dosPorFila = ancho)
                        }
                        val zonas: @Composable () -> Unit = {
                            TarjetaZonasDelBorrador(borrador, corregir, faltas, mostrarFaltas, recintoElegido?.aforo ?: 0, lecturaDelPlano, releerPlano)
                        }
                        val extras: @Composable () -> Unit = {
                            TarjetaExtrasDelBorrador(borrador, corregir, faltas, mostrarFaltas, recintos, conArtistas = false)
                        }
                        if (ancho) {
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(16.dp), verticalAlignment = Alignment.Top) {
                                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                                    arte()
                                    datos()
                                    extras()
                                }
                                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                                    ResumenDeFaltas(visibles)
                                    AvisosDeLaIa(borrador.avisos)
                                    fecha()
                                    zonas()
                                }
                            }
                        } else {
                            ResumenDeFaltas(visibles)
                            AvisosDeLaIa(borrador.avisos)
                            arte()
                            datos()
                            fecha()
                            zonas()
                            extras()
                        }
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
                        compacto = bajo,
                        enFila = ancho,
                        anchoMaximo = V4Dim.AnchoLectura,
                        nota = null,
                        arriba = { V4ProgresoDePasos(pasoAMano, PASOS_A_MANO.size) },
                        pie = {
                            MensajeDeAccion(accionCrear)
                            if (mostrarFaltas && deEstePaso.isNotEmpty()) {
                                Text(deEstePaso.first().mensaje, color = LocalV4.current.bad, style = V4Letra.LabelStrong)
                            }
                            V4Boton(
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
                                icono = if (ultimo) V4Gl.Check else null,
                            )
                        },
                    ) {
                        when (pasoAMano) {
                            0 -> TarjetaDatosDelBorrador(borrador, { borrador = it }, faltas, mostrarFaltas, conTitulo = false)
                            1 -> TarjetaFechaYRecinto(borrador, { borrador = it }, faltas, mostrarFaltas, recintos, onAbrirRecintos, conTitulo = false)
                            2 -> TarjetaZonasDelBorrador(
                                borrador, { borrador = it }, faltas, mostrarFaltas, recintoElegido?.aforo ?: 0, lecturaDelPlano, releerPlano, conTitulo = false,
                            )
                            else -> {
                                ResumenDeFaltas(if (mostrarFaltas) faltas else emptyList())
                                ResumenDelBorrador(borrador, recintoElegido?.nombre, recintoElegido?.zonaHoraria)
                                TarjetaExtrasDelBorrador(borrador, { borrador = it }, faltas, mostrarFaltas, recintos)
                            }
                        }
                    }
                }

                RutaDeCreacion.LISTO -> PantallaEventoCreado(
                    api = api,
                    id = creadoId,
                    funciones = creadoFunciones,
                    avisos = creadoAvisos.lines().filter { it.isNotBlank() },
                    recintos = listaDeRecintos,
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
                    ancho = ancho,
                    compacto = bajo,
                )
            }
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

/**
 * Barra arriba, contenido que se desplaza y el botón negro flotando abajo sobre el contenido que se desvanece. Con `anchoMaximo` el
 * contenido va centrado en una columna de lectura; sin él ocupa todo el ancho (la revisión en dos columnas). `pie` nulo: la
 * pantalla trae sus botones dentro del contenido (teléfono acostado).
 */
@Composable
private fun PantallaConPie(
    titulo: String,
    subtitulo: String?,
    alAtras: () -> Unit,
    scroll: ScrollState,
    nota: String?,
    pie: (@Composable ColumnScope.() -> Unit)?,
    modifier: Modifier = Modifier,
    arriba: (@Composable () -> Unit)? = null,
    compacto: Boolean = false,
    enFila: Boolean = false,
    anchoMaximo: Dp? = null,
    cerrar: Boolean = false,
    contenido: @Composable ColumnScope.() -> Unit,
) {
    Box(modifier.fillMaxSize().imePadding(), contentAlignment = Alignment.TopCenter) {
        Box(Modifier.then(if (anchoMaximo != null) Modifier.widthIn(max = anchoMaximo) else Modifier).fillMaxSize()) {
            Column(Modifier.fillMaxSize()) {
                V4BarraAdmin(titulo, subtitulo = subtitulo, onAtras = alAtras, compacto = compacto, cerrar = cerrar)
                if (arriba != null) Box(Modifier.padding(horizontal = V4Dim.Pad, vertical = 12.dp)) { arriba() }
                Box(Modifier.weight(1f).fillMaxWidth()) {
                    Column(
                        Modifier
                            .fillMaxSize()
                            .verticalScroll(scroll)
                            .padding(horizontal = V4Dim.Pad, vertical = 8.dp),
                        verticalArrangement = Arrangement.spacedBy(16.dp),
                    ) {
                        contenido()
                        // Lo último del contenido queda a la vista por encima del botón flotante.
                        if (pie != null) Spacer(Modifier.height(if (nota != null && !enFila) 150.dp else 120.dp))
                    }
                    // Al desplazarse, lo que sube bajo el título se desvanece en vez de cortarse en seco.
                    if (scroll.value > 0) {
                        Box(
                            Modifier.align(Alignment.TopCenter).fillMaxWidth().height(16.dp)
                                .background(Brush.verticalGradient(listOf(LocalV4.current.bg, Color.Transparent))),
                        )
                    }
                }
            }
            if (pie != null) V4PieDeCrear(Modifier.align(Alignment.BottomCenter), nota = nota, enFila = enFila, contenido = pie)
        }
    }
}

/** Lo que dejó la última acción (IA o alta): el aviso en verde o el error en rojo con el motivo, sin esconder el del servidor. */
@Composable
private fun MensajeDeAccion(accion: AccionEnHoja) {
    val c = LocalV4.current
    accion.aviso?.let { Text(it, color = c.ok, style = V4Letra.LabelStrong) }
    accion.error?.let { Text(it, color = c.bad, style = V4Letra.LabelStrong) }
}

/** Arriba de la revisión: lo que falta, en una sola tarjeta roja, para no tener que buscarlo campo por campo. */
@Composable
private fun ResumenDeFaltas(faltas: List<FaltaDelBorrador>) {
    if (faltas.isEmpty()) return
    V4AvisoDeCrear(
        // Un estadio sin precios trae decenas de faltas iguales: se dicen las primeras y cuántas más.
        lineas = faltas.take(6).map { "• ${it.mensaje}" } + listOfNotNull(if (faltas.size > 6) "• Y ${faltas.size - 6} más." else null),
        tono = V4Tono.Error,
        titulo = if (faltas.size == 1) "Falta 1 cosa" else "Faltan ${faltas.size} cosas",
    )
}

// ───────────────────────── Elegir el camino ─────────────────────────

@Composable
private fun PantallaElegirRuta(alAtras: () -> Unit, alIa: (AtajoIa) -> Unit, alAMano: () -> Unit, ancho: Boolean, compacto: Boolean) {
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.TopCenter) {
        Column(Modifier.widthIn(max = if (ancho) 920.dp else V4Dim.AnchoLectura).fillMaxSize()) {
            V4BarraAdmin("Crear evento", subtitulo = "¿Cómo lo quieres armar?", onAtras = alAtras, compacto = compacto)
            Column(
                Modifier.weight(1f).fillMaxWidth().v4Desplazable().padding(horizontal = V4Dim.Pad, vertical = 12.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                if (ancho) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(16.dp), verticalAlignment = Alignment.Top) {
                        TarjetaConIa({ alIa(AtajoIa.ESCRIBIR) }, alIa, Modifier.weight(1f))
                        TarjetaPasoAPaso(alAMano, Modifier.weight(1f))
                    }
                } else {
                    TarjetaConIa({ alIa(AtajoIa.ESCRIBIR) }, alIa)
                    TarjetaPasoAPaso(alAMano)
                }
                Spacer(Modifier.height(16.dp))
            }
        }
    }
}

/** La tarjeta oscura del camino rápido: negro de marca con un resplandor champaña arriba a la derecha y los tres atajos. */
@Composable
private fun TarjetaConIa(alToque: () -> Unit, alAtajo: (AtajoIa) -> Unit, modifier: Modifier = Modifier) {
    val forma = RoundedCornerShape(V4Dim.R2xl)
    val resplandor = Brush.linearGradient(
        colors = listOf(V4Oro.C700.copy(alpha = 0.62f), V4Negro, V4Negro),
        start = Offset(Float.POSITIVE_INFINITY, 0f),
        end = Offset(0f, Float.POSITIVE_INFINITY),
    )
    Column(
        modifier
            .fillMaxWidth()
            .v4Sombra(2, forma)
            .clip(forma)
            .background(resplandor)
            .border(1.dp, V4Oro.C600.copy(alpha = 0.55f), forma)
            .clickable(role = Role.Button, onClickLabel = "Crear con IA", onClick = alToque)
            .padding(24.dp),
    ) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Top) {
            Box(
                Modifier
                    .size(56.dp)
                    .clip(RoundedCornerShape(V4Dim.RLg))
                    .background(Color.White.copy(alpha = 0.06f))
                    .border(1.dp, V4Oro.C500.copy(alpha = 0.55f), RoundedCornerShape(V4Dim.RLg)),
                contentAlignment = Alignment.Center,
            ) { V4Icono(V4Gl.SparkleFill, V4Oro.C300, tam = 30.dp) }
            Spacer(Modifier.weight(1f))
            Text(
                "Lo más rápido",
                color = V4Negro,
                style = V4Letra.LabelStrong,
                modifier = Modifier.clip(RoundedCornerShape(50)).background(V4Oro.C200).padding(horizontal = 16.dp, vertical = 9.dp),
            )
        }
        Spacer(Modifier.height(24.dp))
        Text("Con IA", color = Color.White, style = V4Letra.Title.copy(fontSize = 40.sp, lineHeight = 44.sp), modifier = Modifier.semantics { heading() })
        Spacer(Modifier.height(8.dp))
        Text(
            "Escribe o dicta el evento en una frase, o sube el cartel. La IA arma el borrador y tú solo lo revisas.",
            color = Color.White.copy(alpha = 0.78f),
            style = V4Letra.Body,
        )
        Spacer(Modifier.height(24.dp))
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Atajo("Escribir", { alAtajo(AtajoIa.ESCRIBIR) }, Modifier.weight(1f)) { V4Icono(V4Gl.Pencil, V4Oro.C200, tam = 26.dp) }
            Atajo("Dictar", { alAtajo(AtajoIa.DICTAR) }, Modifier.weight(1f)) { V4IconoVector(Ph.Microphone, V4Oro.C200, tam = 26.dp) }
            Atajo("Cartel", { alAtajo(AtajoIa.CARTEL) }, Modifier.weight(1f)) { V4IconoVector(Ph.CloudArrowUp, V4Oro.C200, tam = 26.dp) }
        }
    }
}

@Composable
private fun Atajo(texto: String, onClick: () -> Unit, modifier: Modifier = Modifier, glifo: @Composable () -> Unit) {
    val forma = RoundedCornerShape(V4Dim.RLg)
    Column(
        modifier
            .heightIn(min = 88.dp)
            .clip(forma)
            .background(Color.White.copy(alpha = 0.07f))
            .border(1.dp, Color.White.copy(alpha = 0.16f), forma)
            .clickable(role = Role.Button, onClick = onClick)
            .padding(horizontal = 4.dp, vertical = 14.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        glifo()
        Spacer(Modifier.height(8.dp))
        TextoQueSeEncoge(texto, V4Letra.LabelStrong, V4Oro.C200)
    }
}

@Composable
private fun TarjetaPasoAPaso(alToque: () -> Unit, modifier: Modifier = Modifier) {
    val c = LocalV4.current
    val lleno = v4AcentoDelModulo()
    V4Tarjeta(modifier.fillMaxWidth(), radio = V4Dim.R2xl, onClick = alToque, etiquetaDeToque = "Crear paso a paso", relleno = PaddingValues(24.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Top) {
            V4IconoModulo("crear", tam = 56.dp)
            Spacer(Modifier.weight(1f))
            V4Icono(V4Gl.CaretRight, c.tx2, tam = 22.dp, modifier = Modifier.padding(top = 17.dp))
        }
        Spacer(Modifier.height(20.dp))
        Text("Paso a paso", color = c.tx, style = V4Letra.Title.copy(fontSize = 34.sp, lineHeight = 38.sp), modifier = Modifier.semantics { heading() })
        Spacer(Modifier.height(6.dp))
        Text("Cuatro pasos cortos.", color = c.tx2, style = V4Letra.Body)
        Spacer(Modifier.height(18.dp))
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            PASOS_A_MANO.forEach { paso ->
                Column(Modifier.weight(1f)) {
                    Box(Modifier.fillMaxWidth().height(6.dp).clip(RoundedCornerShape(3.dp)).background(lleno))
                    Text(paso, color = c.tx2, style = V4Letra.Meta, modifier = Modifier.padding(top = 10.dp))
                }
            }
        }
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
    enfocarAlEntrar: Boolean,
    compacto: Boolean,
) {
    val c = LocalV4.current
    val tinte = LocalV4Tinte.current
    val enfoque = remember { FocusRequester() }
    LaunchedEffect(Unit) { if (enfocarAlEntrar) runCatching { enfoque.requestFocus() } }
    val armando = accion.trabajando
    Box(Modifier.fillMaxSize().imePadding(), contentAlignment = Alignment.TopCenter) {
        Box(Modifier.widthIn(max = V4Dim.AnchoLectura).fillMaxSize()) {
            Column(Modifier.fillMaxSize()) {
                V4BarraAdmin("Crear con IA", subtitulo = "Cuéntame el evento", onAtras = alAtras, compacto = compacto)
                Column(
                    Modifier.weight(1f).fillMaxWidth().v4Desplazable().padding(horizontal = V4Dim.Pad, vertical = 8.dp),
                    verticalArrangement = Arrangement.spacedBy(16.dp),
                ) {
                    V4TarjetaDeFormulario(null, Modifier.alpha(if (armando) 0.55f else 1f)) {
                        V4CampoForm(
                            valor = texto,
                            onCambio = { onTexto(it.take(6000)) },
                            etiqueta = "Tu frase",
                            lineas = 5,
                            lineasMax = 12,
                            ayuda = "Artista o nombre, día, recinto y precios.",
                            enfoque = enfoque,
                            habilitado = !armando,
                            teclado = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Default),
                        )
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        V4BotonConVector("Dictar", Ph.Microphone, onDictar, habilitado = !armando)
                        V4BotonConVector(
                            if (leyendoCartel) "Preparando…" else if (cartel == null) "Subir cartel" else "Cambiar cartel",
                            Ph.CloudArrowUp,
                            onCartel,
                            habilitado = !armando && !leyendoCartel,
                        )
                    }
                    if (cartel != null) {
                        V4Tarjeta(Modifier.fillMaxWidth(), radio = V4Dim.RXl, relleno = PaddingValues(16.dp)) {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                                cartel.miniatura?.let {
                                    Image(
                                        it,
                                        contentDescription = "Tu cartel",
                                        contentScale = ContentScale.Crop,
                                        modifier = Modifier.size(width = 68.dp, height = 88.dp).clip(RoundedCornerShape(V4Dim.RSm)),
                                    )
                                }
                                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        V4Icono(V4Gl.CheckCircleFill, c.ok, tam = 20.dp)
                                        Spacer(Modifier.width(6.dp))
                                        Text("Cartel listo", color = c.ok, style = V4Letra.Strong)
                                    }
                                    Text("La IA lo lee y queda como el arte del evento.", color = c.tx2, style = V4Letra.Label)
                                }
                                V4Boton("Quitar", onQuitarCartel, estilo = V4EstiloBoton.Texto, anchoCompleto = false, habilitado = !armando)
                            }
                        }
                    }
                    if (texto.isBlank() && !armando) {
                        V4Boton("Probar con un ejemplo", { onTexto(EJEMPLO_PARA_IA) }, estilo = V4EstiloBoton.Texto, anchoCompleto = false)
                    }
                    if (armando) {
                        V4Tarjeta(Modifier.fillMaxWidth(), radio = V4Dim.RXl, relleno = PaddingValues(20.dp)) {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                                CircularProgressIndicator(color = tinte.ev, strokeWidth = 3.dp, modifier = Modifier.size(36.dp))
                                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Text("Armando tu borrador…", color = c.tx, style = V4Letra.Strong)
                                    Text("Tarda unos 15 segundos.", color = c.tx2, style = V4Letra.Label)
                                }
                            }
                        }
                        V4Esqueleto(Modifier.fillMaxWidth().height(96.dp), radio = V4Dim.RXl)
                        V4Esqueleto(Modifier.fillMaxWidth().height(96.dp), radio = V4Dim.RXl)
                    }
                    aviso?.let { V4AvisoDeCrear(listOf(it)) }
                    accion.error?.let { V4AvisoDeCrear(listOf(it), tono = V4Tono.Error, titulo = "No pude armar el borrador") }
                    Spacer(Modifier.height(120.dp))
                }
            }
            V4PieDeCrear(Modifier.align(Alignment.BottomCenter)) {
                V4Boton(
                    if (armando) "Armando…" else "Armar borrador",
                    alArmar,
                    cargando = armando,
                    habilitado = !leyendoCartel,
                    icono = V4Gl.SparkleFill,
                )
            }
        }
    }
}

// ───────────────────────── El arte del borrador ─────────────────────────

/**
 * «Arte del evento» (maquetas 115 y 136). Enseña lo que de verdad hay: el `artwork` del API con sus tamaños, el cartel que subió la
 * persona, o —si todavía no hay nada— que el arte se arma al crear el evento. Nunca pinta un cartel de mentiras.
 */
@Composable
private fun TarjetaDelArte(
    b: BorradorDeEvento,
    cartel: FotoElegida?,
    leyendoCartel: Boolean,
    onCambiar: () -> Unit,
    ancho: Boolean,
) {
    val c = LocalV4.current
    val estado = estadoDelArteDelBorrador(b, hayCartel = cartel != null)
    val arte = b.arte
    val anchoPoster = if (ancho) 150.dp else 112.dp
    val altoPoster = anchoPoster * 4 / 3
    val formaPoster = RoundedCornerShape(V4Dim.RLg)
    V4Tarjeta(Modifier.fillMaxWidth(), radio = V4Dim.RXl, relleno = PaddingValues(20.dp)) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(18.dp), verticalAlignment = Alignment.Top) {
            Box(Modifier.size(anchoPoster, altoPoster).v4Sombra(2, formaPoster).clip(formaPoster).background(c.bg2), contentAlignment = Alignment.Center) {
                when (estado) {
                    EstadoDelArte.LISTO -> V4ImagenEvento(
                        url = null,
                        titulo = b.titulo,
                        modifier = Modifier.fillMaxSize(),
                        arte = arte,
                        uso = UsoArte.CARTEL,
                        anchoPx = 480,
                        tituloDeRespaldo = false,
                    )
                    EstadoDelArte.CARTEL_PROPIO -> cartel?.miniatura?.let {
                        Image(it, contentDescription = "Tu cartel", contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
                    }
                    EstadoDelArte.SE_ARMA_AL_CREAR -> Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        V4Icono(V4Gl.SparkleFill, c.goldText, tam = 30.dp)
                        Text("Arte", color = c.tx3, style = V4Letra.Meta)
                    }
                }
            }
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                when (estado) {
                    EstadoDelArte.LISTO -> V4PildoraDeOrigen(textoDeTamanosDeArte(arte!!), enDuda = false)
                    EstadoDelArte.CARTEL_PROPIO -> V4PildoraDeOrigen("Tu cartel", enDuda = false)
                    EstadoDelArte.SE_ARMA_AL_CREAR -> Unit
                }
                Text("Arte del evento", color = c.tx, style = V4Letra.Section, modifier = Modifier.semantics { heading() })
                Text(
                    when (estado) {
                        EstadoDelArte.LISTO -> "La IA lo armó con el título, la fecha y el recinto."
                        EstadoDelArte.CARTEL_PROPIO -> "Tu cartel queda como el arte del evento."
                        EstadoDelArte.SE_ARMA_AL_CREAR -> "Se arma al crear el evento."
                    },
                    color = c.tx2,
                    style = V4Letra.Body,
                )
                V4EnlaceDeArte(
                    texto = when {
                        leyendoCartel -> "Preparando…"
                        estado == EstadoDelArte.SE_ARMA_AL_CREAR -> "Subir cartel"
                        else -> "Cambiar"
                    },
                    onClick = onCambiar,
                    habilitado = !leyendoCartel,
                )
            }
        }
        // Los tamaños que ya armó el servidor (tableta o teléfono acostado, donde hay lugar): cartel, celular y banner.
        if (ancho && estado == EstadoDelArte.LISTO && arte != null) {
            Spacer(Modifier.height(14.dp))
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.Bottom) {
                MiniaturaDeArte(b, UsoArte.TARJETA, 84.dp, 105.dp, "Cartel")
                MiniaturaDeArte(b, UsoArte.TELEFONO, 50.dp, 108.dp, "Celular")
                MiniaturaDeArte(b, UsoArte.BANNER, 150.dp, 62.dp, "Banner")
            }
        }
    }
}

@Composable
private fun V4EnlaceDeArte(texto: String, onClick: () -> Unit, habilitado: Boolean) {
    val c = LocalV4.current
    Text(
        texto,
        color = if (habilitado) c.goldText else c.tx3,
        style = V4Letra.Strong.copy(fontSize = 15.sp),
        modifier = Modifier
            .heightIn(min = V4Dim.Tap)
            .clip(RoundedCornerShape(50))
            .clickable(enabled = habilitado, role = Role.Button, onClick = onClick)
            .padding(vertical = 12.dp),
    )
}

@Composable
private fun MiniaturaDeArte(b: BorradorDeEvento, uso: UsoArte, ancho: Dp, alto: Dp, etiqueta: String) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(V4Dim.RSm)
    Column(horizontalAlignment = Alignment.Start, verticalArrangement = Arrangement.spacedBy(4.dp)) {
        V4ImagenEvento(
            url = null,
            titulo = b.titulo,
            modifier = Modifier.size(ancho, alto).clip(forma).border(1.dp, c.line, forma),
            arte = b.arte,
            uso = uso,
            anchoPx = 320,
            tituloDeRespaldo = false,
        )
        Text(etiqueta, color = c.tx2, style = V4Letra.Meta)
    }
}

// ───────────────────────── Resumen y evento creado ─────────────────────────

@Composable
private fun ResumenDelBorrador(b: BorradorDeEvento, recinto: String?, zona: String? = null) {
    val c = LocalV4.current
    V4TarjetaDeFormulario(null, separacion = 10.dp) {
        Text("Así queda", color = c.tx3, style = V4Letra.Label)
        Text(b.titulo.ifBlank { "Sin título" }, color = c.tx, style = V4Letra.Section.copy(fontSize = 24.sp, lineHeight = 28.sp), maxLines = 3, overflow = TextOverflow.Ellipsis)
        V4Renglones(
            listOfNotNull(
                etiquetaDeCategoria(b.categoria),
                FechaLocal.etiqueta(b.inicio).ifBlank { "Sin fecha" },
                // La hora se dice en la del recinto: «Hora de Cancún» cuando no es la de Ciudad de México.
                zona?.takeIf { FechaLocal.esValida(b.inicio) }?.let { AdminFechaZona.notaDeLocal(it, b.inicio) },
            ).joinToString(" · "),
            color = c.tx2,
            style = V4Letra.Body,
        )
        Text(recinto ?: "Sin recinto", color = c.tx2, style = V4Letra.Body)
        V4Linea(Modifier.padding(vertical = 4.dp))
        val renglones = if (b.preciosPorPlano) gruposDePrecio(b.zonas, separadas = false).map { Triple(it.etiqueta, it.precio, it.lugares) }
        else b.zonas.map { Triple(it.nombre.ifBlank { "Sin nombre" }, it.precio, it.cupo ?: 0) }
        renglones.forEach { (nombre, precio, lugares) ->
            val detalle = textoDePrecioDeZona(precio) + " · " + textoDeCupoDeZona(lugares)
            // Con letra grande el precio baja a su renglón: a la derecha partía el nombre («Genera / l»).
            if (mx.boletera.mobile.ui.comprador.letraGrande()) {
                Column(Modifier.fillMaxWidth()) {
                    Text(nombre, color = c.tx, style = V4Letra.Strong)
                    Text(detalle.sinPuntoAlInicio(), color = c.tx2, style = V4Letra.Label)
                }
            } else {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Text(nombre, color = c.tx, style = V4Letra.Strong, modifier = Modifier.weight(1f), maxLines = 2)
                    Text(detalle, color = c.tx2, style = V4Letra.Label, maxLines = 2)
                }
            }
        }
        V4Linea(Modifier.padding(vertical = 4.dp))
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text("Cupo total", color = c.tx2, style = V4Letra.Label, modifier = Modifier.weight(1f))
            Text(FormatoEquipo.entero(b.cupoTotal), color = c.tx, style = V4Letra.Strong)
        }
    }
}

@Composable
private fun PantallaEventoCreado(
    api: AdminEventosApi,
    id: String,
    funciones: Int,
    avisos: List<String>,
    recintos: List<RecintoOpcion>,
    alSinSesion: () -> Unit,
    alCambiar: () -> Unit,
    alPublicar: () -> Unit,
    alEditar: () -> Unit,
    alVer: () -> Unit,
    alOtro: () -> Unit,
    alCerrar: () -> Unit,
    ancho: Boolean,
    compacto: Boolean,
) {
    val c = LocalV4.current
    val alcance = rememberCoroutineScope()
    val evento = rememberCarga("creado-$id", 0L, alSinSesion) { api.evento(id) }
    val arteCarga = rememberCarga("creado-arte-$id", 0L, alSinSesion) { api.arteDelEvento(id) }
    var hojaDeArte by remember { mutableStateOf(false) }
    val ev = (evento.estado as? EstadoCarga.Listo)?.dato
    val arte = (arteCarga.estado as? EstadoCarga.Listo)?.dato
    val recinto = ev?.let { e -> recintos.firstOrNull { it.id == e.recintoId } }
    val botonesEnPie = !compacto
    // Con letra grande las cuatro acciones de apoyo tapaban media pantalla: abajo queda «Publicar» y ellas van al final de la lista.
    val apoyoEnLista = botonesEnPie && mx.boletera.mobile.ui.comprador.letraGrande()
    val publicar: @Composable ColumnScope.() -> Unit = { V4Boton("Publicar", alPublicar, icono = V4AdminGl.Difundir) }
    val apoyo: @Composable ColumnScope.() -> Unit = {
        // En tableta las cuatro acciones de apoyo caben en un renglón y se ve lo que quedó del evento. Las dos de texto largo llevan
        // más ancho: a partes iguales «Ver evento» se partía en dos renglones.
        if (ancho) Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            V4Boton("Arte", { hojaDeArte = true }, Modifier.weight(0.8f), estilo = V4EstiloBoton.Secundario)
            V4Boton("Editar", alEditar, Modifier.weight(0.8f), estilo = V4EstiloBoton.Secundario)
            V4Boton("Ver evento", alVer, Modifier.weight(1.2f), estilo = V4EstiloBoton.Texto)
            V4Boton("Crear otro", alOtro, Modifier.weight(1.2f), estilo = V4EstiloBoton.Texto)
        } else Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            V4Boton("Arte", { hojaDeArte = true }, Modifier.weight(1f), estilo = V4EstiloBoton.Secundario, icono = V4Gl.SparkleFill)
            V4Boton("Editar", alEditar, Modifier.weight(1f), estilo = V4EstiloBoton.Secundario, icono = V4AdminGl.Ajustes)
        }
        if (!ancho && apoyoEnLista) {
            V4Boton("Ver evento", alVer, estilo = V4EstiloBoton.Texto)
            V4Boton("Crear otro", alOtro, estilo = V4EstiloBoton.Texto)
        } else if (!ancho) Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            V4Boton("Ver evento", alVer, Modifier.weight(1f), estilo = V4EstiloBoton.Texto)
            V4Boton("Crear otro", alOtro, Modifier.weight(1f), estilo = V4EstiloBoton.Texto)
        }
    }
    val botones: @Composable ColumnScope.() -> Unit = { publicar(); apoyo() }
    PantallaConPie(
        titulo = "Evento creado",
        subtitulo = "Quedó como borrador",
        alAtras = alCerrar,
        scroll = rememberScrollState(),
        nota = null,
        compacto = compacto,
        enFila = false,
        anchoMaximo = V4Dim.AnchoLectura,
        cerrar = true,
        pie = if (apoyoEnLista) publicar else if (botonesEnPie) botones else null,
    ) {
        when (val e = evento.estado) {
            is EstadoCarga.Fallo -> {
                V4AvisoDeCrear(
                    listOf("Tu evento sí se creó, pero no pude leerlo ahora. ${e.error.mensaje}"),
                    tono = V4Tono.Error,
                    titulo = "No se pudo cargar el evento",
                )
                V4Boton("Reintentar", { alcance.launch { evento.cargar(conIndicador = true) } }, estilo = V4EstiloBoton.Secundario, icono = V4Gl.ArrowClockwise, anchoCompleto = false)
            }
            else -> Unit
        }
        val formaPoster = RoundedCornerShape(V4Dim.RLg)
        V4Tarjeta(Modifier.fillMaxWidth(), radio = V4Dim.RXl, relleno = PaddingValues(20.dp)) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(18.dp)) {
                Box(Modifier.size(112.dp, 150.dp).v4Sombra(2, formaPoster).clip(formaPoster).background(c.bg2)) {
                    if (ev == null && evento.estado is EstadoCarga.Cargando) {
                        V4Esqueleto(Modifier.fillMaxSize(), radio = V4Dim.RLg)
                    } else {
                        V4ImagenEvento(
                            url = ev?.imagen,
                            titulo = ev?.titulo.orEmpty(),
                            modifier = Modifier.fillMaxSize(),
                            arte = arte,
                            uso = UsoArte.CARTEL,
                            anchoPx = 480,
                        )
                    }
                }
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    V4Insignia("Borrador", V4Tono.Neutro)
                    Text(ev?.titulo ?: "Tu evento", color = c.tx, style = V4Letra.Section.copy(fontSize = 22.sp, lineHeight = 26.sp), maxLines = 4, overflow = TextOverflow.Ellipsis)
                    ev?.let { V4Renglones(listOfNotNull(FechaLocal.etiqueta(it.inicioLocal), it.notaDeZona).joinToString(" · "), color = c.tx, style = V4Letra.Strong) }
                    ev?.let { Text(it.recintoNombre, color = c.tx2, style = V4Letra.Label, maxLines = 2, overflow = TextOverflow.Ellipsis) }
                    if (funciones > 1) Text("Se crearon $funciones funciones.", color = c.ok, style = V4Letra.LabelStrong)
                }
            }
        }
        avisos.forEach { V4AvisoDeCrear(listOf(it)) }
        if (ev != null) {
            V4Tarjeta(Modifier.fillMaxWidth(), radio = V4Dim.RXl, relleno = PaddingValues(horizontal = 20.dp, vertical = 6.dp)) {
                val hayArte = arte != null || !ev.imagen.isNullOrBlank()
                FilaDeCreado("Arte del evento", if (arte != null) "Listo" else if (hayArte) "Con imagen" else "Se está armando", hecho = hayArte)
                V4Linea()
                val tieneMapa = recinto?.tieneMapa == true
                FilaDeCreado("Mapa del recinto", etiquetaDelEstadoDelMapa(tieneMapa, recinto?.estadoDelMapa), hecho = tieneMapa)
                V4Linea()
                FilaDeCreado("Zonas y precios", resumenDeZonasCreadas(ev.zonas.size, ev.aforo), hecho = ev.zonas.isNotEmpty())
            }
        }
        Text("Nadie lo ve hasta que lo publiques.", color = c.tx2, style = V4Letra.Body, modifier = Modifier.padding(horizontal = 4.dp))
        if (!botonesEnPie) Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(10.dp), content = botones)
        else if (apoyoEnLista) Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(10.dp), content = apoyo)
    }
    if (hojaDeArte) {
        HojaDePoster(
            api,
            id,
            alSinSesion,
            alCambiar = { alcance.launch { evento.cargar(); arteCarga.cargar() }; alCambiar() },
            onCerrar = { hojaDeArte = false },
        )
    }
}

/** Una fila de la lista de «Evento creado»: palomita verde (o reloj ámbar si falta), el nombre y lo que quedó a la derecha. */
@Composable
private fun FilaDeCreado(titulo: String, valor: String, hecho: Boolean) {
    val c = LocalV4.current
    Row(Modifier.fillMaxWidth().heightIn(min = 64.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(28.dp).clip(CircleShape).background(if (hecho) c.ok else c.warn), contentAlignment = Alignment.Center) {
            V4Icono(if (hecho) V4Gl.Check else V4Gl.Clock, c.card, tam = 16.dp)
        }
        Spacer(Modifier.width(14.dp))
        if (mx.boletera.mobile.ui.comprador.letraGrande()) {
            Column(Modifier.weight(1f).padding(vertical = 8.dp)) {
                Text(titulo, color = c.tx, style = V4Letra.Strong)
                Text(valor, color = c.tx2, style = V4Letra.Body)
            }
        } else {
            Text(titulo, color = c.tx, style = V4Letra.Strong, modifier = Modifier.weight(1f), maxLines = 2)
            Spacer(Modifier.width(8.dp))
            Text(valor, color = c.tx2, style = V4Letra.Body, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
    }
}
