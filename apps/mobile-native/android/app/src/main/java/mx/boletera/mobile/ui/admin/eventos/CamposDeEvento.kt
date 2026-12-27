package mx.boletera.mobile.ui.admin.eventos

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDefaults
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.TimeInput
import androidx.compose.material3.TimePicker
import androidx.compose.material3.TimePickerDefaults
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import kotlinx.coroutines.launch
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import java.util.Calendar
import java.util.GregorianCalendar
import java.util.TimeZone
import mx.boletera.mobile.data.AdminFechaZona
import mx.boletera.mobile.data.CATEGORIAS_DE_EVENTO
import mx.boletera.mobile.data.FechaLocal
import mx.boletera.mobile.data.MomentoLocal
import mx.boletera.mobile.data.RecintoOpcion
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.admin.AvisoAmbar
import mx.boletera.mobile.ui.admin.Carga
import mx.boletera.mobile.ui.admin.Carta
import mx.boletera.mobile.ui.admin.ChipFiltro
import mx.boletera.mobile.ui.admin.EstadoCarga
import mx.boletera.mobile.ui.admin.Esqueleto
import mx.boletera.mobile.ui.admin.FilaDeChips
import mx.boletera.mobile.ui.admin.HojaDeGestion
import mx.boletera.mobile.ui.admin.Texto
import mx.boletera.mobile.ui.comun.Alto
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.DatosFila
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.GrupoBT
import mx.boletera.mobile.ui.v4.V4GrupoAdmin
import mx.boletera.mobile.ui.v4.sinPuntoAlInicio
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.Radio
import mx.boletera.mobile.ui.comun.Tipo
import mx.boletera.mobile.ui.v4.V4Dim

/**
 * Las piezas de formulario que comparten crear y editar un evento: fecha y hora con selector, recinto con su mapa,
 * categoría, texto largo y una barra de acciones fija abajo. Todo en 48 a 56 dp y con los colores de la piel.
 */

/** Un campo de texto de varias líneas (la descripción): mismo borde, esquina y etiqueta fija que `CampoBT(relleno = false)`. */
@Composable
internal fun CampoDeTextoLargo(
    valor: String,
    onCambio: (String) -> Unit,
    etiqueta: String,
    modifier: Modifier = Modifier,
    error: String? = null,
    ayuda: String? = null,
    lineasMinimas: Int = 4,
    lineasMaximas: Int = 10,
    maximoDeLetras: Int? = null,
) {
    val piel = LocalPiel.current
    Column(modifier.fillMaxWidth()) {
        Texto(etiqueta, tam = 14.sp, peso = FontWeight.SemiBold, color = if (error != null) piel.peligro else piel.tintaSuave, modifier = Modifier.padding(bottom = 8.dp))
        OutlinedTextField(
            value = valor,
            onValueChange = { nuevo -> onCambio(if (maximoDeLetras != null) nuevo.take(maximoDeLetras) else nuevo) },
            minLines = lineasMinimas,
            maxLines = lineasMaximas,
            isError = error != null,
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
            shape = RoundedCornerShape(V4Dim.RMd),
            textStyle = Tipo.Cuerpo,
            colors = OutlinedTextFieldDefaults.colors(
                focusedContainerColor = piel.superficie,
                unfocusedContainerColor = piel.superficie,
                errorContainerColor = piel.superficie,
                focusedBorderColor = piel.acento,
                unfocusedBorderColor = piel.tintaSuave.copy(alpha = 0.3f),
                errorBorderColor = piel.peligro,
                focusedTextColor = piel.tinta,
                unfocusedTextColor = piel.tinta,
                errorTextColor = piel.tinta,
                cursorColor = piel.acento,
                errorCursorColor = piel.peligro,
            ),
            modifier = Modifier.fillMaxWidth().heightIn(min = Alto.Campo),
        )
        val abajo = error ?: ayuda
        if (abajo != null) {
            Texto(abajo, tam = 14.sp, color = if (error != null) piel.peligro else piel.tintaSuave, modifier = Modifier.padding(start = Esp.M, top = Esp.Mini))
        }
    }
}

/** El texto de un campo que se toca para elegir (fecha, recinto): borde de la piel, 56 dp y un ícono al final. */
@Composable
private fun CampoQueSeToca(
    etiqueta: String,
    modifier: Modifier = Modifier,
    error: String? = null,
    ayuda: String? = null,
    habilitado: Boolean = true,
    alToque: () -> Unit,
    alFinal: @Composable () -> Unit,
    contenido: @Composable ColumnScope.() -> Unit,
) {
    val piel = LocalPiel.current
    val forma = RoundedCornerShape(V4Dim.RMd)
    Column(modifier.fillMaxWidth()) {
        Texto(etiqueta, tam = 14.sp, peso = FontWeight.SemiBold, color = if (error != null) piel.peligro else piel.tintaSuave, modifier = Modifier.padding(bottom = 8.dp))
        Row(
            Modifier
                .fillMaxWidth()
                .heightIn(min = Alto.Campo)
                .background(piel.superficie, forma)
                .border(if (error != null) 2.dp else 1.dp, if (error != null) piel.peligro else piel.tintaSuave.copy(alpha = 0.3f), forma)
                .clickable(enabled = habilitado, role = Role.Button, onClick = alToque)
                .padding(horizontal = Esp.M, vertical = Esp.S),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(Modifier.weight(1f), content = contenido)
            Spacer(Modifier.width(8.dp))
            alFinal()
        }
        val abajo = error ?: ayuda
        if (abajo != null) {
            Texto(abajo, tam = 14.sp, color = if (error != null) piel.peligro else piel.tintaSuave, modifier = Modifier.padding(start = Esp.M, top = Esp.Mini))
        }
    }
}

// ───────────────────────── Fecha y hora ─────────────────────────

/**
 * Fecha y hora de un evento. Vacía dice «Elegir fecha y hora»; con valor dice «dom 14 mar 2027 · 8:00 p. m.».
 * Si es opcional lleva una X para quitarla. El valor es siempre la hora del recinto (`YYYY-MM-DDTHH:mm`).
 */
@Composable
internal fun CampoDeFecha(
    etiqueta: String,
    valor: String,
    onCambio: (String) -> Unit,
    modifier: Modifier = Modifier,
    error: String? = null,
    ayuda: String? = null,
    opcional: Boolean = false,
    habilitado: Boolean = true,
    zonaHoraria: String? = null,
) {
    val piel = LocalPiel.current
    var abierto by remember { mutableStateOf(false) }
    val texto = FechaLocal.etiqueta(valor)
    // «Hora de Cancún» debajo del campo cuando la zona del evento no marca lo mismo que Ciudad de México.
    val nota = remember(valor, zonaHoraria) { zonaHoraria?.let { AdminFechaZona.notaDeLocal(it, valor.ifBlank { null }) } }
    CampoQueSeToca(
        etiqueta = if (opcional) "$etiqueta (opcional)" else etiqueta,
        modifier = modifier,
        error = error,
        ayuda = listOfNotNull(ayuda, nota).joinToString(" · ").ifBlank { null },
        habilitado = habilitado,
        alToque = { abierto = true },
        alFinal = {
            if (opcional && valor.isNotBlank() && habilitado) {
                Box(
                    Modifier
                        .size(Alto.Toque)
                        .clickable(role = Role.Button) { onCambio("") }
                        .semantics { contentDescription = "Quitar $etiqueta" },
                    contentAlignment = Alignment.Center,
                ) { Icon(Ph.X, contentDescription = null, tint = piel.tintaSuave, modifier = Modifier.size(20.dp)) }
            } else {
                Icon(Ph.CalendarBlank, contentDescription = null, tint = piel.tintaSuave, modifier = Modifier.size(22.dp))
            }
        },
    ) {
        Texto(
            if (texto.isBlank()) "Elegir fecha y hora" else texto.sinPuntoAlInicio(),
            color = if (texto.isBlank()) piel.tintaSuave else piel.tinta,
            peso = FontWeight.Medium,
            tabular = true,
        )
    }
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

private fun milisDelDiaEnUtc(m: MomentoLocal): Long {
    val c = GregorianCalendar(TimeZone.getTimeZone("UTC"))
    c.clear()
    c.set(m.anio, m.mes - 1, m.dia, 0, 0, 0)
    return c.timeInMillis
}

private fun diaDeMilisUtc(ms: Long): Triple<Int, Int, Int> {
    val c = GregorianCalendar(TimeZone.getTimeZone("UTC"))
    c.timeInMillis = ms
    return Triple(c.get(Calendar.YEAR), c.get(Calendar.MONTH) + 1, c.get(Calendar.DAY_OF_MONTH))
}

/**
 * Dos pasos cortos: primero el día (calendario) y luego la hora. Con la pantalla baja (teléfono acostado) la hora se
 * escribe en los dos campos en vez del reloj de carátula, que no cabe.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun SelectorDeFechaYHora(
    titulo: String,
    inicial: String,
    zonaHoraria: String?,
    onElegir: (String) -> Unit,
    onCerrar: () -> Unit,
) {
    val piel = LocalPiel.current
    val base = remember(inicial) {
        FechaLocal.partes(inicial) ?: FechaLocal.partes(FechaLocal.sugerida(System.currentTimeMillis(), zonaHoraria))!!
    }
    var paso by remember { mutableIntStateOf(0) }
    var dia by remember { mutableStateOf(Triple(base.anio, base.mes, base.dia)) }

    if (paso == 0) {
        val estado = rememberDatePickerState(
            initialSelectedDateMillis = milisDelDiaEnUtc(base),
            yearRange = IntRange(2020, 2045),
        )
        DatePickerDialog(
            onDismissRequest = onCerrar,
            confirmButton = {
                BotonBT(
                    "Siguiente: la hora",
                    {
                        estado.selectedDateMillis?.let { dia = diaDeMilisUtc(it) }
                        paso = 1
                    },
                    Modifier.padding(end = Esp.S, bottom = Esp.S),
                    anchoCompleto = false,
                )
            },
            dismissButton = {
                BotonBT("Cancelar", onCerrar, Modifier.padding(bottom = Esp.S), estilo = EstiloBoton.Texto, anchoCompleto = false)
            },
            shape = RoundedCornerShape(Radio.Tarjeta),
            colors = DatePickerDefaults.colors(containerColor = piel.superficie),
        ) {
            DatePicker(
                state = estado,
                title = { Texto(titulo, tam = 14.sp, color = piel.tintaSuave, modifier = Modifier.padding(start = Esp.L, top = Esp.M, end = Esp.L)) },
                colors = DatePickerDefaults.colors(
                    containerColor = piel.superficie,
                    titleContentColor = piel.tintaSuave,
                    headlineContentColor = piel.tinta,
                    weekdayContentColor = piel.tintaSuave,
                    subheadContentColor = piel.tintaSuave,
                    navigationContentColor = piel.tinta,
                    yearContentColor = piel.tinta,
                    currentYearContentColor = piel.acento,
                    selectedYearContentColor = piel.fondo,
                    selectedYearContainerColor = piel.acento,
                    dayContentColor = piel.tinta,
                    selectedDayContentColor = piel.fondo,
                    selectedDayContainerColor = piel.acento,
                    todayContentColor = piel.acento,
                    todayDateBorderColor = piel.acento,
                ),
            )
        }
        return
    }

    val bajo = LocalConfiguration.current.screenHeightDp < 640
    val reloj = rememberTimePickerState(initialHour = base.hora, initialMinute = base.minuto, is24Hour = false)
    val coloresReloj = TimePickerDefaults.colors(
        clockDialColor = piel.borde,
        clockDialSelectedContentColor = piel.fondo,
        clockDialUnselectedContentColor = piel.tinta,
        selectorColor = piel.acento,
        containerColor = piel.superficie,
        periodSelectorBorderColor = piel.borde,
        periodSelectorSelectedContainerColor = piel.acento,
        periodSelectorUnselectedContainerColor = piel.superficie,
        periodSelectorSelectedContentColor = piel.fondo,
        periodSelectorUnselectedContentColor = piel.tinta,
        timeSelectorSelectedContainerColor = piel.acento,
        timeSelectorUnselectedContainerColor = piel.borde,
        timeSelectorSelectedContentColor = piel.fondo,
        timeSelectorUnselectedContentColor = piel.tinta,
    )
    Dialog(onDismissRequest = onCerrar) {
        Surface(shape = RoundedCornerShape(Radio.Tarjeta), color = piel.superficie) {
            Column(Modifier.padding(Esp.L), verticalArrangement = Arrangement.spacedBy(Esp.M)) {
                Texto("Hora de ${FechaLocal.etiquetaDelDia(MomentoLocal(dia.first, dia.second, dia.third, 0, 0).texto)}", tam = 14.sp, color = piel.tintaSuave)
                // La hora se dice en la del evento, no en la del teléfono: «Hora de Cancún» cuando no es la de Ciudad de México.
                val notaDeZona = remember(dia, zonaHoraria) {
                    zonaHoraria?.let { AdminFechaZona.notaDeLocal(it, MomentoLocal(dia.first, dia.second, dia.third, 12, 0).texto) }
                }
                if (notaDeZona != null) Texto(notaDeZona, tam = 14.sp, color = piel.tintaSuave)
                if (bajo) TimeInput(state = reloj, colors = coloresReloj) else TimePicker(state = reloj, colors = coloresReloj)
                Row(horizontalArrangement = Arrangement.spacedBy(Esp.S)) {
                    BotonBT("Atrás", { paso = 0 }, Modifier.weight(1f), estilo = EstiloBoton.Secundario)
                    BotonBT(
                        "Listo",
                        { onElegir(MomentoLocal(dia.first, dia.second, dia.third, reloj.hour, reloj.minute).texto) },
                        Modifier.weight(1f),
                    )
                }
            }
        }
    }
}

// ───────────────────────── Recinto ─────────────────────────

/**
 * El recinto del evento. Muestra su nombre, ciudad, aforo y si ya tiene mapa; al tocar abre la lista para cambiarlo.
 * Las listas vienen de `admin/venues`; mientras llegan va un esqueleto y si fallan, un aviso con «Reintentar».
 * `onAbrirRecintos` (cuando existe la pantalla de recintos) deja crear o editar el mapa desde aquí.
 */
@Composable
internal fun CampoDeRecinto(
    recintos: Carga<List<RecintoOpcion>>,
    elegidoId: String,
    onElegir: (RecintoOpcion) -> Unit,
    modifier: Modifier = Modifier,
    error: String? = null,
    habilitado: Boolean = true,
    nota: String? = null,
    onAbrirRecintos: (() -> Unit)? = null,
) {
    val piel = LocalPiel.current
    var abierto by remember { mutableStateOf(false) }
    val alcance = rememberCoroutineScope()
    when (val e = recintos.estado) {
        EstadoCarga.Cargando -> Esqueleto(modifier.fillMaxWidth().height(Alto.Campo), RoundedCornerShape(V4Dim.RMd))
        is EstadoCarga.Fallo -> Column(modifier, verticalArrangement = Arrangement.spacedBy(Esp.S)) {
            AvisoAmbar("No se pudieron cargar los recintos. ${e.error.mensaje}")
            // Sin esto una falla de red dejaba el evento sin recinto y sin forma de volver a pedirlo (no se podía crear ni editar).
            BotonBT(
                "Reintentar",
                { alcance.launch { recintos.cargar(conIndicador = true) } },
                estilo = EstiloBoton.Secundario,
                icono = Ph.ArrowsClockwise,
                anchoCompleto = false,
            )
        }
        is EstadoCarga.Listo -> {
            val lista = e.dato
            val elegido = lista.firstOrNull { it.id == elegidoId }
            Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Esp.S)) {
                CampoQueSeToca(
                    etiqueta = "Recinto",
                    error = error,
                    ayuda = nota,
                    habilitado = habilitado,
                    alToque = { abierto = true },
                    alFinal = { Icon(Ph.MapPin, contentDescription = null, tint = piel.tintaSuave, modifier = Modifier.size(22.dp)) },
                ) {
                    if (elegido == null) {
                        Texto("Elegir recinto", color = piel.tintaSuave, peso = FontWeight.Medium)
                    } else {
                        Texto(elegido.nombre, peso = FontWeight.Medium, maxLineas = 2)
                        Texto("${elegido.subtitulo} · ${elegido.textoDelMapa}", tam = 14.sp, color = piel.tintaSuave, maxLineas = 2)
                    }
                }
                if (onAbrirRecintos != null) {
                    BotonBT(
                        if (elegido != null && elegido.tieneMapa) "Ver o editar el mapa del recinto" else "Crear el mapa del recinto",
                        onAbrirRecintos,
                        estilo = EstiloBoton.Texto,
                        icono = Ph.MapTrifold,
                        anchoCompleto = false,
                    )
                }
            }
            if (abierto) {
                HojaDeGestion(titulo = "Recinto", subtitulo = "El mapa y el aforo salen del recinto que elijas.", onCerrar = { abierto = false }, textoCerrar = "Cancelar") {
                    if (lista.isEmpty()) {
                        AvisoAmbar("Esta organización todavía no tiene recintos. Créalos en Recintos y vuelve.")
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
                        BotonBT(
                            "Crear o editar recintos y mapas",
                            { abierto = false; onAbrirRecintos() },
                            estilo = EstiloBoton.Secundario,
                            icono = Ph.MapTrifold,
                        )
                    }
                }
            }
        }
    }
}

// ───────────────────────── Categoría y pequeñas ─────────────────────────

/** Las once categorías del panel como chips que se acomodan en renglones. */
@Composable
internal fun ChipsDeCategoria(elegida: String, onElegir: (String) -> Unit, modifier: Modifier = Modifier, habilitado: Boolean = true) {
    val piel = LocalPiel.current
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Esp.S)) {
        Texto("Categoría", tam = 14.sp, color = piel.tintaSuave)
        FilaDeChips(envolver = true) {
            CATEGORIAS_DE_EVENTO.forEach { c ->
                ChipFiltro(c.etiqueta, activo = c.clave == elegida, onClick = { if (habilitado) onElegir(c.clave) })
            }
        }
    }
}

/** Una fila con interruptor de 56 dp: «Se puede revender», «Reembolsable». */
@Composable
internal fun FilaConInterruptor(titulo: String, subtitulo: String?, valor: Boolean, onCambio: (Boolean) -> Unit, habilitado: Boolean = true) {
    GrupoBT(
        filas = listOf(
            DatosFila(
                titulo = titulo,
                subtitulo = subtitulo,
                chevron = false,
                interruptor = valor,
                onClick = if (habilitado) ({ onCambio(!valor) }) else null,
            ),
        ),
    )
}

/** Barra fija abajo de una pantalla completa: el botón de seguir o crear siempre a la vista, sobre el teclado. */
@Composable
internal fun PieFijo(modifier: Modifier = Modifier, contenido: @Composable ColumnScope.() -> Unit) {
    val piel = LocalPiel.current
    Column(modifier.fillMaxWidth().background(piel.fondo).imePadding().navigationBarsPadding()) {
        Box(Modifier.fillMaxWidth().height(1.dp).background(piel.borde))
        Column(
            Modifier.fillMaxWidth().padding(horizontal = V4Dim.Pad, vertical = Esp.S + Esp.Mini),
            verticalArrangement = Arrangement.spacedBy(Esp.S),
            content = contenido,
        )
    }
}

/** Una tarjeta de formulario con su título; los campos van dentro, separados por 16 dp. */
@Composable
internal fun TarjetaDeFormulario(
    titulo: String,
    modifier: Modifier = Modifier,
    subtitulo: String? = null,
    contenido: @Composable ColumnScope.() -> Unit,
) {
    val piel = LocalPiel.current
    Carta(modifier) {
        Texto(titulo, tam = 20.sp, peso = FontWeight.SemiBold)
        if (!subtitulo.isNullOrBlank()) Texto(subtitulo, tam = 14.sp, color = piel.tintaSuave, modifier = Modifier.padding(top = Esp.Mini))
        Spacer(Modifier.height(Esp.M))
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Esp.M), content = contenido)
    }
}
