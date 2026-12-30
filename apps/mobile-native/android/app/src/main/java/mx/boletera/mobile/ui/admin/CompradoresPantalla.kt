package mx.boletera.mobile.ui.admin

import androidx.compose.foundation.layout.FlowRow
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
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.SearchOff
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.AdminApi
import mx.boletera.mobile.data.Comprador
import mx.boletera.mobile.data.FiltroOrdenes
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.OrdenAdmin
import mx.boletera.mobile.data.OrdenDeCompradores
import mx.boletera.mobile.data.agruparCompradores
import mx.boletera.mobile.data.csvDeCompradores
import mx.boletera.mobile.data.etiquetaCanal
import mx.boletera.mobile.data.etiquetaDeOrden
import mx.boletera.mobile.data.etiquetaEstadoOrden
import mx.boletera.mobile.data.fraseDevolucionDelPersonal
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.CampoBT
import mx.boletera.mobile.ui.comun.ConfirmacionBT
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.Radio
import mx.boletera.mobile.ui.comun.escribirCorreo
import mx.boletera.mobile.ui.comun.inicialesDe
import mx.boletera.mobile.ui.v4.V4AvatarIniciales
import mx.boletera.mobile.ui.v4.v4CorreoAlPintar
import mx.boletera.mobile.ui.v4.V4CampoBusqueda
import mx.boletera.mobile.ui.v4.V4ChipFiltro
import mx.boletera.mobile.ui.v4.V4Dim
import mx.boletera.mobile.ui.v4.V4Letra
import mx.boletera.mobile.ui.v4.V4Piel
import mx.boletera.mobile.ui.v4.V4Renglones
import mx.boletera.mobile.ui.v4.v4MatizDe

/** Cuántas órdenes recientes se juntan para armar el directorio: 4 páginas del API. Más allá, se busca por nombre, correo o folio. */
private const val PAGINAS_DE_COMPRADORES = 4

/**
 * Compradores (sección de Órdenes): quién compró, cuánto y cuándo, armado con las órdenes recientes; el buscador pregunta al API
 * por nombre, correo o folio. Tocar a alguien abre sus órdenes y sus boletos, y desde ahí se reenvían.
 */
@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
internal fun CompradoresPantalla(
    admin: AdminApi,
    rol: String?,
    alSinSesion: () -> Unit,
    cabecera: @Composable () -> Unit,
) {
    val piel = LocalPiel.current
    val alcance = rememberCoroutineScope()
    var texto by rememberSaveable { mutableStateOf("") }
    var buscado by rememberSaveable { mutableStateOf("") }
    var orden by rememberSaveable { mutableStateOf(OrdenDeCompradores.RECIENTES) }
    var abierto by remember { mutableStateOf<String?>(null) }
    var ordenAbierta by remember { mutableStateOf<OrdenAdmin?>(null) }
    LaunchedEffect(texto) {
        if (texto.trim() != buscado) {
            delay(500)
            buscado = texto.trim()
        }
    }
    val carga = rememberCarga("compradores|$buscado", 0L, alSinSesion, recordar = true) {
        val todas = mutableListOf<OrdenAdmin>()
        var cursor: String? = null
        var paginas = 0
        var hayMas: Boolean
        do {
            val pagina = admin.ordenes(FiltroOrdenes(texto = buscado), cursor)
            todas += pagina.ordenes
            cursor = pagina.siguiente
            hayMas = pagina.hayMas && cursor != null
            paginas++
        } while (hayMas && paginas < PAGINAS_DE_COMPRADORES)
        ResultadoDeCompradores(todas, hayMas)
    }

    V4Piel {
    PullTodo(refrescando = carga.refrescando, alJalar = { alcance.launch { carga.cargar(conIndicador = true) } }, modifier = Modifier.fillMaxSize()) {
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = V4Dim.Pad, end = V4Dim.Pad, bottom = Esp.L),
            verticalArrangement = Arrangement.spacedBy(Esp.S),
        ) {
            item(key = "cabecera") {
                Column(verticalArrangement = Arrangement.spacedBy(Esp.S)) {
                    cabecera()
                    V4CampoBusqueda(
                        valor = texto,
                        onCambio = { texto = it },
                        pista = "Nombre, correo o folio",
                        onBuscar = { buscado = texto.trim() },
                    )
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        OrdenDeCompradores.entries.forEach { o -> V4ChipFiltro(o.etiqueta, activo = o == orden, onClick = { orden = o }) }
                    }
                }
            }
            when (val e = carga.estado) {
                EstadoCarga.Cargando -> items(5, key = { "esq$it" }) { Esqueleto(Modifier.fillMaxWidth().height(84.dp), RoundedCornerShape(Radio.Tarjeta)) }
                is EstadoCarga.Fallo -> item(key = "fallo") { EstadoError(e.error, { alcance.launch { carga.cargar() } }) }
                is EstadoCarga.Listo -> {
                    val directorio = agruparCompradores(e.dato.ordenes, orden)
                    e.aviso?.let { aviso -> item(key = "aviso") { AvisoDeActualizacion(aviso, e.actualizadoMs) } }
                    if (directorio.compradores.isEmpty()) {
                        item(key = "vacio") {
                            EstadoVacio(
                                icono = Icons.Outlined.SearchOff,
                                titulo = if (buscado.isBlank()) "Todavía no hay compradores" else "No encontramos a nadie",
                                frase = if (buscado.isBlank()) "Cuando alguien compre boletos aparecerá aquí." else "Prueba con otro nombre, un correo o el folio de la orden.",
                                modulo = if (buscado.isBlank()) "compradores" else "buscar",
                            )
                        }
                    } else {
                        item(key = "nota") {
                            val base = if (e.dato.hayMas) "Según las ${e.dato.ordenes.size} órdenes más recientes${if (buscado.isBlank()) "; busca por nombre o correo para encontrar a alguien más." else "."}"
                            else "${cuantos(directorio.compradores.size, "comprador", "compradores")} en ${cuantos(e.dato.ordenes.size, "orden", "órdenes")}."
                            Texto(
                                base + if (directorio.sinIdentificar > 0) " ${cuantos(directorio.sinIdentificar, "orden", "órdenes")} de taquilla sin comprador no se cuentan." else "",
                                tam = 14.sp,
                                color = piel.tintaSuave,
                            )
                        }
                        items(directorio.compradores, key = { it.clave }) { c -> FilaDeComprador(c) { abierto = c.clave } }
                        item(key = "csv") {
                            val contexto = LocalContext.current
                            val accion = rememberAccionEnHoja(alSinSesion)
                            var nota by remember { mutableStateOf<String?>(null) }
                            Column(verticalArrangement = Arrangement.spacedBy(Esp.S), modifier = Modifier.padding(top = Esp.S)) {
                                BotonBT(
                                    "Exportar compradores (CSV)",
                                    {
                                        nota = null
                                        alcance.launch {
                                            accion.correr(null) {
                                                val ahora = System.currentTimeMillis()
                                                nota = guardarYCompartirCsv(contexto, "compradores-${FormatoEquipo.fechaIsoDelDiaMx(ahora)}.csv", bytesDeCsv(csvDeCompradores(directorio.compradores)))
                                            }
                                        }
                                    },
                                    estilo = EstiloBoton.Secundario,
                                    icono = Ph.Export,
                                    cargando = accion.trabajando,
                                )
                                MensajesDeAccion(accion)
                                nota?.let { Texto(it, tam = 14.sp, color = piel.aviso) }
                            }
                        }
                    }
                }
            }
        }
    }
    }
    val elegido = (carga.estado as? EstadoCarga.Listo)?.dato?.let { agruparCompradores(it.ordenes, orden).compradores.firstOrNull { c -> c.clave == abierto } }
    if (elegido != null) {
        // Una hoja a la vez: la orden toma el lugar del comprador (no se apila encima) y al cerrarla se vuelve a él.
        val o = ordenAbierta
        if (o != null) {
            DetalleOrden(orden = o, admin = admin, rol = rol, alSinSesion = alSinSesion, alCambiar = { alcance.launch { carga.cargar() } }, onCerrar = { ordenAbierta = null })
        } else {
            HojaDeComprador(elegido, admin, rol, alSinSesion, onAbrirOrden = { ordenAbierta = it }, onCerrar = { abierto = null })
        }
    }
}

/** Lo que trajo la búsqueda: las órdenes y si había más que no se leyeron. */
internal data class ResultadoDeCompradores(val ordenes: List<OrdenAdmin>, val hayMas: Boolean)

@Composable
private fun FilaDeComprador(c: Comprador, onClick: () -> Unit) {
    val piel = LocalPiel.current
    // Con letra al tope lo gastado baja con el resto: al lado, el nombre se quedaba en tres letras.
    val apilada = androidx.compose.ui.platform.LocalDensity.current.fontScale >= 1.6f
    Carta(Modifier.clickable(role = Role.Button, onClick = onClick)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            // El mismo avatar que en Órdenes: iniciales sobre el color del evento de su última compra.
            val clave = c.ordenesRecientes.firstOrNull()?.let { it.eventoId ?: it.evento }?.takeIf { it.isNotBlank() } ?: c.titulo
            V4AvatarIniciales(inicialesDe(c.nombre, c.correo), v4MatizDe(clave), Modifier.padding(end = Esp.M), tam = 44.dp, modulo = "compradores")
            Column(Modifier.weight(1f).padding(end = Esp.S)) {
                Texto(c.titulo, peso = FontWeight.SemiBold, maxLineas = if (apilada) 3 else 1)
                c.correo?.let { if (c.titulo != it) Texto(it.v4CorreoAlPintar(), tam = 14.sp, color = piel.tintaSuave, maxLineas = if (apilada) 3 else 1) }
                val ultima = FormatoEquipo.fechaHora24(c.ultimaCompra)
                val compras = listOfNotNull(cuantos(c.ordenes.size, "orden", "órdenes"), c.boletos.takeIf { it > 0 }?.let { FormatoEquipo.boletos(it) }).joinToString(", ")
                // Si no caben, la última compra baja completa a su renglón, sin dejar el punto colgando.
                V4Renglones(
                    listOfNotNull(compras, ultima.takeIf { it.isNotBlank() }).joinToString(" · "),
                    color = piel.tintaSuave,
                    style = V4Letra.Label.copy(fontSize = 12.sp, lineHeight = 16.sp, fontWeight = FontWeight.Normal),
                )
                if (apilada) Cifra(FormatoEquipo.pesos(c.gastado), 18.sp, piel.tinta)
            }
            if (!apilada) Cifra(FormatoEquipo.pesos(c.gastado), 18.sp, piel.tinta)
        }
    }
}

/** Un comprador: lo que lleva gastado, sus órdenes y la manera de reenviarle sus boletos o escribirle. */
@Composable
private fun HojaDeComprador(
    c: Comprador,
    admin: AdminApi,
    rol: String?,
    alSinSesion: () -> Unit,
    onAbrirOrden: (OrdenAdmin) -> Unit,
    onCerrar: () -> Unit,
) {
    val piel = LocalPiel.current
    val contexto = LocalContext.current
    val alcance = rememberCoroutineScope()
    val accion = rememberAccionEnHoja(alSinSesion, c.clave)
    var reenviando by remember(c.clave) { mutableStateOf(false) }
    val puedeReenviar = rol?.uppercase() in ROLES_QUE_REENVIAN
    val ultima = c.ordenesRecientes.firstOrNull { it.estado == "COMPLETED" && !it.sinCorreoReal }

    HojaDeGestion(titulo = c.titulo, subtitulo = c.correo, onCerrar = onCerrar) {
        DosColumnas(
            izquierda = { m ->
                CifraDeReporte(
                    "Ha gastado",
                    FormatoEquipo.pesos(c.gastado),
                    m,
                    nota = c.ordenesConReembolsoParcial.takeIf { it > 0 }?.let { "Sin descontar el reembolso parcial de ${cuantos(it, "orden", "órdenes")}" },
                )
            },
            derecha = { m -> CifraDeReporte("Boletos", FormatoEquipo.entero(c.boletos), m, nota = cuantos(c.ordenes.size, "orden", "órdenes")) },
        )
        if (c.sePuedeEscribir) {
            BotonBT(
                "Escribirle",
                { escribirCorreo(contexto, c.correo.orEmpty(), "Tus boletos de Black Ticket", "Hola ${c.nombre ?: ""}".trim() + ",\n\n") },
                estilo = EstiloBoton.Secundario,
                icono = Ph.EnvelopeSimple,
            )
        }
        if (puedeReenviar && ultima != null) {
            BotonBT(
                "Reenviar boletos de la última orden",
                { reenviando = true },
                estilo = EstiloBoton.Secundario,
                icono = Ph.PaperPlaneTilt,
                cargando = accion.trabajando,
            )
        }
        MensajesDeAccion(accion)
        TituloSeccion("Compras")
        c.ordenesRecientes.forEach { o ->
            Carta(Modifier.clickable(role = Role.Button, onClick = { onAbrirOrden(o) })) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.Top) {
                    Column(Modifier.weight(1f).padding(end = Esp.S)) {
                        Texto(o.folio, peso = FontWeight.SemiBold, maxLineas = 1, tabular = true)
                        Texto(o.evento, tam = 14.sp, color = piel.tintaSuave, maxLineas = 2)
                    }
                    Texto(FormatoEquipo.pesos(o.total), peso = FontWeight.Bold, maxLineas = 1, tabular = true)
                }
                // La frase larga va sola en su renglón: al lado dejaría la fecha sin lugar.
                val devuelta = o.devolucion != null
                val estadoAparte = devuelta || o.estado == "PENDING_REFUND"
                if (estadoAparte) {
                    Etiquetita(etiquetaDeOrden(o.estado, o.devolucion), colorDeEstadoOrden(o.estado, devuelta), Modifier.padding(top = Esp.S), lineas = 2)
                }
                o.devolucion?.let { d ->
                    Texto(
                        fraseDevolucionDelPersonal(FormatoEquipo.pesos(d.monto, 2), FormatoEquipo.fechaHora24(d.fecha), d.por),
                        tam = 12.sp,
                        color = piel.tintaSuave,
                        maxLineas = 3,
                        modifier = Modifier.padding(top = Esp.Mini),
                    )
                }
                Row(Modifier.fillMaxWidth().padding(top = Esp.S), horizontalArrangement = Arrangement.spacedBy(Esp.S), verticalAlignment = Alignment.CenterVertically) {
                    if (!estadoAparte) Etiquetita(etiquetaEstadoOrden(o.estado), colorDeEstadoOrden(o.estado))
                    Texto(
                        listOfNotNull(FormatoEquipo.fechaHora24(o.creada).ifBlank { null }, etiquetaCanal(o.canal).ifBlank { null }, o.boletos.takeIf { it > 0 }?.let { FormatoEquipo.boletos(it) }).joinToString(" · "),
                        tam = 12.sp,
                        color = piel.tintaSuave,
                        maxLineas = 2,
                        modifier = Modifier.weight(1f),
                    )
                }
            }
        }
        Texto("Toca una orden para ver sus boletos, reenviarlos o pedir un reembolso.", tam = 14.sp, color = piel.tintaSuave)
    }

    if (reenviando && ultima != null) {
        ConfirmacionBT(
            titulo = "¿Reenviar los boletos?",
            mensaje = "Mandamos otra vez a ${ultima.correo} el correo con los boletos de la orden ${ultima.folio} (${ultima.evento}).",
            textoAccion = "Reenviar",
            onConfirmar = {
                reenviando = false
                alcance.launch { accion.correr("Mandamos otra vez los boletos a ${ultima.correo}.") { admin.reenviarBoletos(ultima.id) } }
            },
            onCancelar = { reenviando = false },
        )
    }
}
