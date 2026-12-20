package mx.boletera.mobile.ui.puerta

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Warning
import androidx.compose.material.icons.outlined.CloudDone
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material.icons.outlined.PersonSearch
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import mx.boletera.mobile.data.*
import mx.boletera.mobile.ui.Fuentes
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comun.ColumnaCentrada
import mx.boletera.mobile.ui.comun.ConLetraAcotada
import mx.boletera.mobile.ui.comun.MedidasEquipo
import mx.boletera.mobile.ui.taquilla.AlturaBoton
import mx.boletera.mobile.ui.taquilla.AlturaBotonPrincipal
import mx.boletera.mobile.ui.taquilla.BotonContorno
import mx.boletera.mobile.ui.taquilla.BotonGrande
import mx.boletera.mobile.ui.taquilla.EstadoCargando
import mx.boletera.mobile.ui.taquilla.EstadoError
import mx.boletera.mobile.ui.taquilla.EstadoVacio
import mx.boletera.mobile.ui.taquilla.FilaMonto
import mx.boletera.mobile.ui.taquilla.HojaInferior
import mx.boletera.mobile.ui.taquilla.Monto
import mx.boletera.mobile.ui.taquilla.Pastilla
import mx.boletera.mobile.ui.taquilla.Texto
import mx.boletera.mobile.ui.taquilla.tocable

// ───────────────────────── Veredicto a pantalla grande ─────────────────────────

// Colores del veredicto: oscuros a propósito para que el texto blanco pase 7:1 (se lee de lejos y con sol).
private val VerdePase = Color(0xFF0B5A29)
private val RojoRechazo = Color(0xFF9B1111)
private val AmbarAviso = Color(0xFF8A3D06)

/**
 * El color de cada modo (paridad con iOS b8a8d79 y d3022b0): Entrada es teal y Salida azul. El verde queda solo para PASE
 * y el café solo para el aviso: con prisa, la banda del modo y el veredicto se confundían. Blanco sobre ambos: más de 7:1.
 */
internal fun fondoDelModo(modo: ModoPuerta): Color =
    if (modo == ModoPuerta.ENTRADA) Color(0xFF0A5C66) else Color(0xFF1D4F8C)

// Los mismos tres tonos, claros: el destello de pantalla completa y el marco de la cámara.
private val VerdeDestello = Color(0xFF4ADE80)
private val RojoDestello = Color(0xFFFF4D4D)
private val AmbarDestello = Color(0xFFFFB347)

/**
 * Cuánto dura el veredicto: un PASE 2.5 s (4 s si trae algo que revisar o se validó sin poder comprobar el código);
 * un aviso 4 s. Un RECHAZO NO se cierra solo: se queda hasta que la persona de la puerta lo toca, para que nunca se
 * pase de largo.
 */
internal fun duracionDelVeredicto(r: ResultadoPuerta): Long? = when (r) {
    is ResultadoPuerta.Pase -> if (!r.boleto.nota.isNullOrBlank() || (r.sinRed && !r.firmaVerificada)) 4000L else 2500L
    is ResultadoPuerta.Aviso -> 4000L
    is ResultadoPuerta.Rechazo -> null
}

/** El tono con el que se ve un resultado: un PASE sin poder comprobar el código NUNCA se ve verde completo. */
internal fun tonoDeResultado(r: ResultadoPuerta): TonoVeredicto = when (r) {
    is ResultadoPuerta.Pase -> presentacionDePase(r).tono
    is ResultadoPuerta.Rechazo -> TonoVeredicto.ROJO
    is ResultadoPuerta.Aviso -> TonoVeredicto.AMBAR
}

private fun colorDeSheet(t: TonoVeredicto): Color = when (t) {
    TonoVeredicto.VERDE -> VerdePase
    TonoVeredicto.AMBAR -> AmbarAviso
    TonoVeredicto.ROJO -> RojoRechazo
}

/**
 * Destello de pantalla completa de ~300 ms con el color del resultado: se ve de reojo aunque la mirada esté en la fila.
 * No intercepta toques.
 */
@Composable
internal fun DestelloDeVeredicto(visible: VeredictoVisible?, modifier: Modifier = Modifier) {
    val alfa = remember { Animatable(0f) }
    val color = when (visible?.resultado?.let(::tonoDeResultado)) {
        TonoVeredicto.VERDE -> VerdeDestello
        TonoVeredicto.ROJO -> RojoDestello
        TonoVeredicto.AMBAR -> AmbarDestello
        null -> Color.Transparent
    }
    LaunchedEffect(visible?.id) {
        if (visible == null) return@LaunchedEffect
        alfa.snapTo(0.55f)
        alfa.animateTo(0f, tween(300))
    }
    if (alfa.value > 0.01f) Box(modifier.fillMaxSize().background(color.copy(alpha = alfa.value)))
}

/**
 * Hoja grande verde «Pase», roja con el motivo o ámbar con un aviso (o con un pase sin señal que no se pudo comprobar).
 * El pase y el aviso se cierran solos; el rechazo se queda hasta que se toca. Cada resultado suena y vibra distinto
 * (ver el ViewModel).
 *
 * Tamaños: salen de `ReglasVeredicto.medidas` con el ancho y el alto reales de la hoja, así que en un teléfono, una
 * tableta o un teléfono acostado la palabra llena el lugar sin salirse. La letra del teléfono se acota a 1.3 y la
 * hoja se desplaza: con letra enorme nada queda fuera. Lo primero que se lee es la palabra y lo que hay que hacer.
 */
@Composable
internal fun VeredictoPuerta(
    visible: VeredictoVisible?,
    onCerrar: (Long) -> Unit,
    modifier: Modifier = Modifier,
    alturaFraccion: Float = 0.66f,
) {
    // Se recuerda el último para que la hoja se vea mientras sale animada.
    var ultimo by remember { mutableStateOf<VeredictoVisible?>(null) }
    if (visible != null) ultimo = visible

    LaunchedEffect(visible?.id) {
        val v = visible ?: return@LaunchedEffect
        val duracion = duracionDelVeredicto(v.resultado) ?: return@LaunchedEffect
        delay(duracion)
        onCerrar(v.id)
    }

    AnimatedVisibility(
        visible = visible != null,
        modifier = modifier,
        enter = slideInVertically(initialOffsetY = { it }),
        exit = slideOutVertically(targetOffsetY = { it }),
    ) {
        val v = ultimo ?: return@AnimatedVisibility
        val tono = tonoDeResultado(v.resultado)
        val color = colorDeSheet(tono)
        BoxWithConstraints(Modifier.fillMaxWidth()) {
            val altoHoja = maxHeight * alturaFraccion
            val medidas = ReglasVeredicto.medidas(maxWidth.value, altoHoja.value, palabraGrande(v.resultado))
            ConLetraAcotada(ReglasVeredicto.LETRA_TOPE) {
                // «Toca para cerrar» va FIJO al pie de la hoja y lo demás se desplaza encima: con el teléfono a 1x vertical,
                // acostado o con letra grande, la pista nunca queda fuera de pantalla ni reducida a una raya (PU-G1).
                Column(
                    Modifier
                        .fillMaxWidth()
                        .height(altoHoja)
                        .background(color, RoundedCornerShape(topStart = 32.dp, topEnd = 32.dp))
                        .clickable(role = Role.Button, onClickLabel = "Cerrar") { onCerrar(v.id) }
                        .navigationBarsPadding()
                        .padding(horizontal = 24.dp)
                        .padding(top = 16.dp, bottom = 10.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    // Si el contenido es más alto que la hoja se desplaza, y un degradado abajo lo dice: la última caja ya no parece
                    // «recortada» (A6-PUERTA-03).
                    val desplazamiento = remember(v.id) { androidx.compose.foundation.ScrollState(0) }
                    Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.Center) {
                        Column(
                            Modifier
                                .widthIn(max = medidas.anchoTextoDp.dp)
                                .fillMaxWidth()
                                .verticalScroll(desplazamiento)
                                .padding(bottom = if (desplazamiento.canScrollForward || desplazamiento.canScrollBackward) 28.dp else 0.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                        ) {
                            when (val r = v.resultado) {
                                is ResultadoPuerta.Pase -> ContenidoDePase(r, medidas, conIcono = altoHoja >= 380.dp)
                                is ResultadoPuerta.Rechazo -> ContenidoDeRechazo(r, medidas, conIcono = altoHoja >= 380.dp)
                                is ResultadoPuerta.Aviso -> ContenidoDeAviso(r, medidas, conIcono = altoHoja >= 380.dp)
                            }
                        }
                        if (desplazamiento.canScrollForward) {
                            Box(
                                Modifier
                                    .align(Alignment.BottomCenter)
                                    .fillMaxWidth()
                                    .height(32.dp)
                                    .background(androidx.compose.ui.graphics.Brush.verticalGradient(listOf(Color.Transparent, color))),
                            )
                        }
                    }
                    // La hoja se cierra con un toque en cualquier parte, también el pase y el aviso (que se cierran solos).
                    Texto(
                        "Toca para cerrar",
                        color = Color.White.copy(alpha = 0.92f),
                        tamano = 18.sp,
                        peso = FontWeight.SemiBold,
                        alineacion = TextAlign.Center,
                        modifier = Modifier.padding(top = 8.dp),
                    )
                }
            }
        }
    }
}

/** La palabra más larga del titular: de ella depende el tamaño (un titular de varias palabras baja de renglón). */
private fun palabraGrande(r: ResultadoPuerta): String {
    val titular = when (r) {
        is ResultadoPuerta.Pase -> r.accion.titulo
        is ResultadoPuerta.Rechazo -> r.titulo
        is ResultadoPuerta.Aviso -> r.titulo
    }
    return titular.split(' ').maxByOrNull { it.length } ?: titular
}

/**
 * La palabra grande del veredicto. Su tamaño ya viene medido para el ancho de la hoja y no crece con la letra del
 * teléfono (ya es enorme); un titular de varias palabras baja de renglón en vez de cortarse con «…».
 */
@Composable
private fun PalabraGrande(texto: String, tamanoSp: Float) {
    val escala = LocalDensity.current.fontScale
    val tamano = (tamanoSp / escala).sp
    Text(
        texto,
        color = Color.White,
        fontSize = tamano,
        lineHeight = tamano * 1.04f,
        fontWeight = FontWeight.Bold,
        fontFamily = Fuentes.Titulos,
        textAlign = TextAlign.Center,
        maxLines = 3,
        modifier = Modifier.fillMaxWidth(),
    )
}

/** El ícono del veredicto: la forma también dice el resultado, no solo el color. */
@Composable
private fun IconoDeVeredicto(icono: ImageVector, tamano: Dp = 64.dp) {
    Icon(icono, contentDescription = null, tint = Color.White, modifier = Modifier.size(tamano))
    Spacer(Modifier.height(4.dp))
}

@Composable
private fun ContenidoDePase(r: ResultadoPuerta.Pase, m: MedidasVeredicto, conIcono: Boolean) {
    val b = r.boleto
    val p = presentacionDePase(r)
    val titularSp = m.titularSp.sp
    if (conIcono) {
        IconoDeVeredicto(if (p.tono == TonoVeredicto.AMBAR) Icons.Outlined.Warning else Icons.Outlined.Check)
    }
    PalabraGrande(p.palabra, m.palabraSp)
    p.subpalabra?.let {
        Spacer(Modifier.height(2.dp))
        Texto(
            it,
            color = Color.White,
            tamano = (m.titularSp * 0.9f).sp,
            peso = FontWeight.Bold,
            alineacion = TextAlign.Center,
        )
    }
    // Lo que hay que revisar va justo debajo de la palabra: es lo que cambia lo que hace la persona de la puerta.
    if (!b.nota.isNullOrBlank()) {
        Spacer(Modifier.height(12.dp))
        Column(
            Modifier.fillMaxWidth().background(Color.Black.copy(alpha = 0.32f), RoundedCornerShape(16.dp)).padding(14.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Texto("Revisa antes de dejar pasar", color = Color.White, tamano = 16.sp, alineacion = TextAlign.Center)
            Texto(b.nota, color = Color.White, tamano = (m.detalleSp * 0.95f).sp, peso = FontWeight.Bold, alineacion = TextAlign.Center)
        }
    }
    Spacer(Modifier.height(10.dp))
    Texto(
        b.titular ?: if (r.sinRed) "Sin nombre del titular" else "Sin nombre en el boleto",
        color = Color.White,
        tamano = titularSp,
        peso = FontWeight.Bold,
        alineacion = TextAlign.Center,
        maxLineas = 2,
    )
    if (!r.sinRed) {
        Spacer(Modifier.height(6.dp))
        Texto(lugarSinPartir(b.lugar), color = Color.White, tamano = (m.detalleSp * 1.05f).sp, alineacion = TextAlign.Center, maxLineas = 2)
        b.tipo?.let { Texto(it, color = Color.White, tamano = (m.detalleSp * 0.9f).sp, alineacion = TextAlign.Center, maxLineas = 2) }
        b.funcion?.let { Texto(it, color = Color.White, tamano = 17.sp, alineacion = TextAlign.Center, maxLineas = 1) }
    } else {
        Texto(codigoLegible(b.codigo).let { if (it.isEmpty()) "Boleto" else "Boleto $it" }, color = Color.White, tamano = (m.detalleSp * 0.9f).sp, alineacion = TextAlign.Center)
    }
    // Sin señal: qué se hizo y qué sigue, con palabras de la puerta (sin «firma del QR»).
    p.explicacion?.let {
        Spacer(Modifier.height(12.dp))
        Texto(
            it,
            color = Color.White,
            tamano = (m.detalleSp * 0.85f).coerceAtLeast(17f).sp,
            peso = FontWeight.SemiBold,
            alineacion = TextAlign.Center,
            modifier = Modifier.fillMaxWidth().background(Color.Black.copy(alpha = 0.30f), RoundedCornerShape(14.dp)).padding(12.dp),
        )
    }
}

@Composable
private fun ContenidoDeRechazo(r: ResultadoPuerta.Rechazo, m: MedidasVeredicto, conIcono: Boolean) {
    if (conIcono) IconoDeVeredicto(Icons.Outlined.Close)
    PalabraGrande(r.titulo, m.palabraSp)
    Spacer(Modifier.height(10.dp))
    Texto(r.detalle, color = Color.White, tamano = (m.titularSp * 0.9f).sp, peso = FontWeight.Bold, alineacion = TextAlign.Center)
    r.consejo?.let {
        Spacer(Modifier.height(10.dp))
        Texto(it, color = Color.White, tamano = (m.detalleSp * 0.85f).coerceAtLeast(17f).sp, alineacion = TextAlign.Center)
    }
    r.codigo?.let {
        Spacer(Modifier.height(8.dp))
        Texto("Boleto ${codigoLegible(it)}", color = Color.White, tamano = 17.sp, alineacion = TextAlign.Center)
    }
    if (r.sinRed) {
        Spacer(Modifier.height(10.dp))
        Texto(
            "Sin señal: se revisó con la lista del teléfono.",
            color = Color.White,
            tamano = 17.sp,
            alineacion = TextAlign.Center,
            modifier = Modifier.fillMaxWidth().background(Color.Black.copy(alpha = 0.30f), RoundedCornerShape(14.dp)).padding(10.dp),
        )
    }
}

/**
 * Un aviso no es del boleto: el titular tiene el mismo tamaño que los demás veredictos, abajo va en grande lo que hay
 * que hacer («REPITE EL ESCANEO») y luego la explicación con palabras claras.
 */
@Composable
private fun ContenidoDeAviso(r: ResultadoPuerta.Aviso, m: MedidasVeredicto, conIcono: Boolean) {
    if (conIcono) IconoDeVeredicto(Icons.Outlined.Warning)
    PalabraGrande(r.titulo, m.palabraSp)
    Spacer(Modifier.height(12.dp))
    Texto(
        accionDeAviso(r.tipo),
        color = Color.White,
        tamano = m.titularSp.sp,
        peso = FontWeight.Bold,
        alineacion = TextAlign.Center,
        modifier = Modifier.fillMaxWidth().background(Color.Black.copy(alpha = 0.32f), RoundedCornerShape(16.dp)).padding(12.dp),
    )
    Spacer(Modifier.height(10.dp))
    Texto(r.detalle, color = Color.White, tamano = (m.detalleSp * 0.95f).sp, peso = FontWeight.SemiBold, alineacion = TextAlign.Center)
}

// ───────────────────────── Historial de escaneos ─────────────────────────

/**
 * Los últimos 20 escaneos: hora (la del teléfono; con fecha si fue otro día), resultado, de quién era, la zona y el
 * código con un solo formato. Sirve para revisar un veredicto que se pasó de largo.
 */
@Composable
internal fun HojaDeHistorial(vm: PuertaViewModel, onCerrar: () -> Unit) {
    val piel = LocalPiel.current
    // «Cerrar» arriba (la X) y también FIJO al pie: la lista se desplaza entre las dos y nunca lo tapa, ni en horizontal
    // ni a 2.0 (PU-G7).
    HojaInferior(
        onCerrar = onCerrar,
        pie = { BotonContorno("Cerrar", onCerrar) },
    ) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Texto("Últimos escaneos", tamano = 22.sp, peso = FontWeight.Bold, modifier = Modifier.weight(1f).padding(vertical = 8.dp), maxLineas = 2)
            Box(
                Modifier.size(AlturaBoton).tocable("Cerrar", true, onCerrar),
                contentAlignment = Alignment.Center,
            ) {
                Icon(Icons.Outlined.Close, contentDescription = "Cerrar", tint = piel.tinta, modifier = Modifier.size(28.dp))
            }
        }
        if (vm.historial.isEmpty()) {
            Texto("Todavía no has escaneado nada en esta sesión.", color = piel.tintaSuave, modifier = Modifier.padding(bottom = 12.dp))
        }
        val ahora = System.currentTimeMillis()
        vm.historial.forEach { r ->
            val renglon = renglonDeHistorial(r.resultado)
            val color = when (renglon.tono) {
                TonoVeredicto.VERDE -> piel.acento
                TonoVeredicto.AMBAR -> Color(0xFFFFB347)
                TonoVeredicto.ROJO -> Color(0xFFFF8A80)
            }
            Row(
                Modifier.fillMaxWidth().padding(vertical = 6.dp).heightIn(min = 56.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(Modifier.size(14.dp).background(color, androidx.compose.foundation.shape.CircleShape))
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f)) {
                    Texto(renglon.titulo, peso = FontWeight.Bold, maxLineas = 2, color = color)
                    // Sin elipsis a la fuerza: con letra grande el renglón baja de línea y se lee completo.
                    Texto(renglon.principal, color = piel.tinta, maxLineas = 4)
                    renglon.apoyo?.let { Texto(it, color = piel.tintaSuave, maxLineas = 4) }
                }
                Spacer(Modifier.width(8.dp))
                Texto(horaDeHistorial(r.ms, ahora), color = piel.tinta, maxLineas = 2, alineacion = TextAlign.End)
            }
        }
    }
}

// ───────────────────────── En vivo ─────────────────────────

@Composable
internal fun EnVivoScreen(vm: PuertaViewModel, enLinea: Boolean) {
    when (val r = vm.enVivo) {
        CargaPersonal.Cargando -> EstadoCargando(texto = "Cargando el conteo…", onReintentar = vm::refrescarEnVivo)
        is CargaPersonal.Falla -> EstadoError(r.error.mensaje, r.error.sinSenal, vm::refrescarEnVivo)
        is CargaPersonal.Listo -> ConteoEnVivo(
            v = r.datos,
            cifras = cifrasEnVivo(r.datos, vm.sinConfirmar),
            estadoDeEnvio = estadoDeSincronizacion(enLinea, vm.pendientes, vm.sincronizando),
            chip = chipDeSenal(enLinea, vm.pendientes, vm.sincronizando, vm.lista is EstadoLista.Lista),
        )
    }
}

/**
 * Conteo en vivo. Colores con significado y siempre los mismos: verde = dentro y entradas, azul = lo que falta por
 * entrar, ámbar = salidas. Las cifras llevan coma de millar (12,345).
 */
@Composable
private fun ConteoEnVivo(v: PuertaEnVivo, cifras: CifrasEnVivo, estadoDeEnvio: String, chip: ChipSenal?) {
    val piel = LocalPiel.current
    val verde = piel.acento
    val azul = Color(0xFF7FC4FF)
    val ambar = Color(0xFFF2B54A)
    val avance = cifras.avance
    ColumnaCentrada(Modifier, maximo = MedidasEquipo.COLUMNA_MAX_DP.dp) {
    Column(
        Modifier.fillMaxHeight().verticalScroll(rememberScrollState()).padding(16.dp),
    ) {
        // El mismo estado de envío que el encabezado y el Perfil: «Sin señal · 3 por enviar» / «Todo enviado». Va en su propia
        // pastilla con ícono, no suelto arriba como si fuera el título de la pantalla (PU-A4-09).
        val colorEnvio = if (chip == null) piel.acento else Color(0xFFFFB347)
        Row(
            Modifier.fillMaxWidth().background(piel.superficie, RoundedCornerShape(14.dp)).padding(horizontal = 14.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(
                if (chip == null) Icons.Outlined.CloudDone else Icons.Outlined.CloudOff,
                contentDescription = null,
                tint = colorEnvio,
                modifier = Modifier.size(22.dp),
            )
            Spacer(Modifier.width(10.dp))
            Column(Modifier.weight(1f)) {
                Texto(chip?.texto ?: estadoDeEnvio, color = piel.tinta, peso = FontWeight.SemiBold, maxLineas = 3)
                if (chip != null) Texto(estadoDeEnvio, color = piel.tintaSuave, maxLineas = 3)
            }
        }
        Spacer(Modifier.height(12.dp))
        Column(
            Modifier.fillMaxWidth().background(piel.superficie, RoundedCornerShape(20.dp)).padding(20.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Texto("Dentro ahora", color = piel.tintaSuave, tamano = 18.sp)
            Monto(miles(cifras.dentro), tamano = 80.sp, color = verde)
            Spacer(Modifier.height(8.dp))
            Box(Modifier.fillMaxWidth().height(14.dp).background(piel.borde, RoundedCornerShape(7.dp))) {
                Box(Modifier.fillMaxWidth(avance).fillMaxHeight().background(verde, RoundedCornerShape(7.dp)))
            }
            Spacer(Modifier.height(8.dp))
            Texto("Han entrado ${miles(cifras.entraron)} de ${miles(cifras.esperados)}", color = piel.tinta, tamano = 18.sp, alineacion = TextAlign.Center)
            // Lo de este teléfono que el servidor aún no cuenta ya va sumado arriba, y se dice (PU6-02 de iOS).
            cifras.rotulo?.let { Texto(it, color = piel.tintaSuave, tamano = 16.sp, alineacion = TextAlign.Center) }
        }

        Spacer(Modifier.height(12.dp))
        // Con letra grande las cifras se acotan: «12,345» no cabe en media pantalla a 200 %.
        ConLetraAcotada {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Dato("Faltan por entrar", miles(cifras.faltan), azul, Modifier.weight(1f))
                Dato("Han salido", miles(cifras.salieron), ambar, Modifier.weight(1f))
            }
        }
        Spacer(Modifier.height(12.dp))

        Column(Modifier.fillMaxWidth().background(piel.superficie, RoundedCornerShape(20.dp)).padding(16.dp)) {
            Texto("Entradas por minuto · últimos 10 min", color = piel.tintaSuave)
            Spacer(Modifier.height(10.dp))
            // Diez rayas idénticas sin datos parecían un error (PU-A4-09): sin entradas se dice con palabras, sin gráfica.
            if (hayActividadPorMinuto(v.porMinuto, v.ultimosDiezMin)) {
                BarrasPorMinuto(v.porMinuto, verde)
                Spacer(Modifier.height(6.dp))
                Texto("${miles(v.ultimosDiezMin)} entradas en 10 minutos", color = piel.tinta)
            } else {
                Texto("Todavía no hay entradas en los últimos 10 minutos.", color = piel.tinta)
            }
        }

        if (cifras.filas.isNotEmpty()) {
            Spacer(Modifier.height(12.dp))
            Column(Modifier.fillMaxWidth().background(piel.superficie, RoundedCornerShape(20.dp)).padding(16.dp)) {
                Texto("Por puerta", tamano = 20.sp, peso = FontWeight.Bold)
                // Cada fila dice TODO con rótulo («Entraron 5 · Salieron 1 · Dentro 4»): antes un «4 dentro» suelto.
                cifras.filas.forEach { f ->
                    Column(Modifier.fillMaxWidth().padding(top = 10.dp)) {
                        Texto(f.nombre, peso = FontWeight.SemiBold, maxLineas = 2)
                        Texto(renglonDePuerta(f), color = piel.tintaSuave, maxLineas = 2)
                    }
                }
            }
        }
        Spacer(Modifier.height(16.dp))
    }
    }
}

@Composable
private fun Dato(etiqueta: String, valor: String, color: Color, modifier: Modifier) {
    val piel = LocalPiel.current
    Column(
        modifier.background(piel.superficie, RoundedCornerShape(20.dp)).padding(16.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Monto(valor, tamano = 36.sp, color = color)
        Texto(etiqueta, color = piel.tintaSuave, alineacion = TextAlign.Center)
    }
}

@Composable
private fun BarrasPorMinuto(valores: List<Int>, color: Color) {
    val maximo = (valores.maxOrNull() ?: 0).coerceAtLeast(1)
    Row(
        Modifier.fillMaxWidth().height(72.dp),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalAlignment = Alignment.Bottom,
    ) {
        valores.forEach { n ->
            val alto = (n.toFloat() / maximo).coerceIn(0.06f, 1f)
            Box(Modifier.weight(1f).fillMaxHeight(alto).background(if (n == 0) color.copy(alpha = 0.25f) else color, RoundedCornerShape(4.dp)))
        }
    }
}

// ───────────────────────── Buscar ─────────────────────────

@Composable
internal fun BuscarScreen(vm: PuertaViewModel) {
    val piel = LocalPiel.current
    val foco = LocalFocusManager.current
    val ambar = Color(0xFFF2B54A)
    val puedeBuscar = vm.consulta.trim().length >= 2
    // Con el teléfono acostado el selector Entrada/Salida va junto al campo: el resultado ya no se queda en una franja (PU-G3).
    val apaisado = LocalConfiguration.current.screenHeightDp < 480

    val campo: @Composable (Modifier) -> Unit = { m ->
        OutlinedTextField(
            value = vm.consulta,
            onValueChange = { vm.consulta = it },
            modifier = m.heightIn(min = AlturaBoton),
            placeholder = { Texto("Nombre, correo o código", color = piel.tintaSuave) },
            singleLine = true,
            textStyle = TextStyle(color = piel.tinta, fontSize = 18.sp),
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.None, imeAction = ImeAction.Search),
            keyboardActions = KeyboardActions(onSearch = {
                foco.clearFocus()
                vm.buscar()
            }),
            shape = RoundedCornerShape(16.dp),
            colors = OutlinedTextFieldDefaults.colors(
                focusedBorderColor = ambar,
                unfocusedBorderColor = piel.borde,
                cursorColor = ambar,
                focusedContainerColor = piel.superficie,
                unfocusedContainerColor = piel.superficie,
            ),
        )
    }
    val botonBuscar: @Composable () -> Unit = {
        Box(
            Modifier
                .size(AlturaBoton)
                .background(if (puedeBuscar) ambar else piel.superficie, RoundedCornerShape(16.dp))
                .tocable("Buscar", puedeBuscar) {
                    foco.clearFocus()
                    vm.buscar()
                },
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                Icons.Outlined.Search,
                contentDescription = "Buscar",
                tint = if (puedeBuscar) Color(0xFF1A1205) else piel.tintaSuave,
                modifier = Modifier.size(30.dp),
            )
        }
    }

    // Con letra grande el modo y el campo ocupaban ~45 % de la pantalla y los resultados quedaban en una franja (PU-A4-02): con
    // resultados, el encabezado pasa a ser el primer renglón de la lista y se desplaza con ella.
    val letraGrande = androidx.compose.ui.platform.LocalDensity.current.fontScale >= 1.3f
    val hayLista = (vm.busqueda as? CargaPersonal.Listo)?.datos?.isNotEmpty() == true
    // A6-PUERTA-05: también a 1x en vertical (≈46 % de la pantalla antes del primer resultado): el modo y el campo se
    // desplazan con la lista. Acostado el encabezado ya es una sola fila baja y se queda fijo, salvo con letra grande.
    val encabezadoEnLista = hayLista && (letraGrande || !apaisado)
    val encabezado: @Composable (Boolean) -> Unit = { conMargen ->
        Column(
            Modifier.fillMaxWidth()
                .padding(horizontal = if (conMargen) 16.dp else 0.dp, vertical = if (apaisado) 6.dp else 12.dp),
        ) {
            if (apaisado) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    InterruptorDeModo(vm, Modifier.weight(0.8f), sobreCamara = false)
                    campo(Modifier.weight(1.2f))
                    botonBuscar()
                }
            } else {
                InterruptorDeModo(vm, Modifier.fillMaxWidth(), sobreCamara = false)
                Spacer(Modifier.height(10.dp))
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    campo(Modifier.weight(1f))
                    botonBuscar()
                }
            }
        }
    }

    ColumnaCentrada(Modifier, maximo = (if (apaisado) 760 else MedidasEquipo.COLUMNA_MAX_DP).dp) {
    Column(Modifier.fillMaxSize()) {
        if (!encabezadoEnLista) encabezado(true)

        when (val r = vm.busqueda) {
            null -> EstadoVacio(
                Icons.Outlined.PersonSearch,
                "¿No trae el teléfono?",
                "Busca por nombre, correo o código del boleto, confirma su identificación y déjalo pasar.",
                ambar,
            )
            CargaPersonal.Cargando -> EstadoCargando(texto = "Buscando…", onReintentar = vm::buscar)
            is CargaPersonal.Falla -> EstadoError(r.error.mensaje, r.error.sinSenal, vm::buscar)
            is CargaPersonal.Listo -> {
                if (r.datos.isEmpty()) {
                    EstadoVacio(Icons.Outlined.Search, "Sin resultados", "Prueba con otro nombre o con el correo de la compra.", ambar)
                } else {
                    val grupos = remember(r.datos) { agruparPorTitular(r.datos) }
                    LazyColumn(
                        Modifier.fillMaxSize(),
                        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 4.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        if (encabezadoEnLista) item(key = "encabezado") { encabezado(false) }
                        items(grupos, key = { g -> g.boletos.first().id }) { g ->
                            if (g.boletos.size == 1) {
                                val b = g.boletos.first()
                                TarjetaDeBoleto(b, vm.modo, onCambiarModo = vm::cambiarModo) { vm.pedirAdmision(b) }
                            } else {
                                TarjetaDeGrupo(g, vm.modo) { vm.pedirAdmision(g.quePasan(vm.modo)) }
                            }
                        }
                        item { Spacer(Modifier.height(12.dp)) }
                    }
                }
            }
        }
    }
    }

    if (vm.porAdmitir.isNotEmpty()) HojaDeAdmision(vm, vm.porAdmitir)
}

/**
 * Varios boletos de la misma persona (PU-G4): un solo resumen, la lista de lugares y UN botón que deja pasar a todos los
 * que faltan con una sola confirmación de identificación.
 */
@Composable
private fun TarjetaDeGrupo(g: GrupoDeBusqueda, modo: ModoPuerta, onElegir: () -> Unit) {
    val piel = LocalPiel.current
    val pasan = g.quePasan(modo)
    Column(
        Modifier
            .fillMaxWidth()
            .background(piel.superficie, RoundedCornerShape(18.dp))
            .padding(16.dp),
    ) {
        Texto(g.titular ?: "Sin nombre", tamano = 20.sp, peso = FontWeight.Bold, maxLineas = 2)
        g.correo?.let { Texto(it, color = piel.tintaSuave, maxLineas = 2) }
        Texto(g.resumen, color = piel.tinta, peso = FontWeight.SemiBold, modifier = Modifier.padding(top = 4.dp))
        Spacer(Modifier.height(8.dp))
        g.boletos.forEach { b ->
            val colorEstado = when (b.estado.uppercase()) {
                "SOLD" -> piel.acento
                "USED" -> Color(0xFFF2B54A)
                else -> Color(0xFFFF8A80)
            }
            Row(Modifier.fillMaxWidth().padding(vertical = 3.dp), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(10.dp).background(colorEstado, androidx.compose.foundation.shape.CircleShape))
                Spacer(Modifier.width(10.dp))
                Texto(b.descripcion, color = piel.tintaSuave, maxLineas = 3, modifier = Modifier.weight(1f))
                Spacer(Modifier.width(8.dp))
                Texto(b.estadoLegible, color = colorEstado, maxLineas = 1)
            }
            // Cuándo y por dónde entró (o salió): lo que el portero necesita para decidir con un «ya entró».
            b.movimiento?.let { Texto(it, color = colorEstado, maxLineas = 2, modifier = Modifier.padding(start = 20.dp, bottom = 3.dp)) }
        }
        Spacer(Modifier.height(12.dp))
        if (pasan.isNotEmpty()) {
            val verbo = if (modo == ModoPuerta.ENTRADA) "Dejar pasar" else "Registrar salida"
            BotonGrande(
                if (pasan.size == 1) verbo else "$verbo a los ${pasan.size}",
                onElegir,
                fondo = fondoDelModo(modo),
                tinta = Color.White,
            )
        } else {
            Texto(
                if (modo == ModoPuerta.ENTRADA) "Ya entraron todos" else "Todavía no entra ninguno",
                color = piel.tintaSuave,
                peso = FontWeight.SemiBold,
            )
        }
    }
}

@Composable
private fun TarjetaDeBoleto(b: PuertaBoletoBuscado, modo: ModoPuerta, onCambiarModo: (ModoPuerta) -> Unit, onElegir: () -> Unit) {
    val piel = LocalPiel.current
    val rojoClaro = Color(0xFFFF8A80)
    val colorEstado = when (b.estado.uppercase()) {
        "SOLD" -> piel.acento
        "USED" -> Color(0xFFF2B54A)
        else -> rojoClaro
    }
    val puede = b.puedePasar(modo)
    Column(
        Modifier
            .fillMaxWidth()
            .background(piel.superficie, RoundedCornerShape(18.dp))
            .padding(16.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Texto(b.titular ?: "Sin nombre", tamano = 20.sp, peso = FontWeight.Bold, maxLineas = 2)
                b.correo?.let { Texto(it, color = piel.tintaSuave, maxLineas = 1) }
            }
            Spacer(Modifier.width(8.dp))
            Pastilla(b.estadoLegible, colorEstado)
        }
        Spacer(Modifier.height(4.dp))
        Texto(b.descripcion, color = piel.tintaSuave, maxLineas = 3)
        b.movimiento?.let { Texto(it, color = colorEstado, peso = FontWeight.SemiBold, maxLineas = 2) }
        Texto("Código ${codigoLegible(b.codigo)}", color = piel.tintaSuave, maxLineas = 1)
        if (!b.nota.isNullOrBlank()) Texto("Revisa: ${b.nota}", color = Color(0xFFFFB347), modifier = Modifier.padding(top = 4.dp))
        Spacer(Modifier.height(12.dp))
        if (puede) {
            BotonGrande(
                if (modo == ModoPuerta.ENTRADA) "Dejar pasar" else "Registrar salida",
                onElegir,
                fondo = fondoDelModo(modo),
                tinta = Color.White,
            )
        } else {
            // «Ya entró» una sola vez (PU-A4-07): la pastilla de arriba ya lo dice; aquí va lo que se puede hacer. Si con el otro
            // modo sí pasa (ya entró y la puerta está en Entrada), el botón es «Cambiar a Salida» y cambia el modo.
            val otroModo = CambioDeModoPuerta.sugerido(b, modo)
            if (otroModo != null) {
                BotonGrande(
                    CambioDeModoPuerta.textoDelBoton(otroModo),
                    { onCambiarModo(otroModo) },
                    fondo = fondoDelModo(otroModo),
                    tinta = Color.White,
                )
            } else if (b.motivoDeBloqueo(modo) != b.estadoLegible) {
                // «Revendido: no pasa» y «Todavía no entra» no repiten la pastilla; «Ya entró» sí lo haría y se calla.
                Texto(
                    b.motivoDeBloqueo(modo),
                    color = if (b.estado.uppercase() == "SOLD") piel.tintaSuave else rojoClaro,
                    peso = FontWeight.SemiBold,
                )
            }
        }
    }
}

/**
 * Confirmar la identidad (A6-PUERTA-01). El nombre ya viene escrito con el del boleto (se puede corregir si su identificación
 * lo escribe distinto) y el botón solo se activa cuando se marca «Vi su identificación».
 *
 * La tarea (nombre, «Vi su identificación», botón) siempre se puede terminar:
 *  - vertical: lo que se hace va FIJO al pie (campo, casilla y botón) y lo que se lee (quién es y qué boletos) se desplaza arriba;
 *  - teléfono acostado: dos columnas, lo que se lee a la izquierda y lo que se hace a la derecha, todo en el desplazamiento;
 *  - la letra se acota a 1.5 dentro de la hoja: con 2.0 el pie se comía toda la altura y el campo y la casilla no se veían.
 * El botón apagado dice QUÉ falta («Marca «Vi su identificación»») en vez de una línea de aviso aparte.
 */
@Composable
private fun HojaDeAdmision(vm: PuertaViewModel, boletos: List<PuertaBoletoBuscado>) {
    val piel = LocalPiel.current
    val b = boletos.first()
    // La llave incluye cuántos faltan: si uno se registró y otro falló, la hoja vuelve a pedir lo que falta sin repetir.
    var nombre by rememberSaveable(b.id) { mutableStateOf(b.nombreParaConfirmar) }
    var vioIdentificacion by rememberSaveable(b.id) { mutableStateOf(false) }
    val entrada = vm.modo == ModoPuerta.ENTRADA
    val verbo = if (entrada) "Dejar pasar" else "Registrar salida"
    val apaisado = LocalConfiguration.current.screenHeightDp < 480
    val motivo = ReglasAdmision.motivoApagado(nombre, vioIdentificacion, vm.admitiendo, salida = !entrada)
    val etiqueta = ReglasAdmision.etiquetaDelBoton(verbo, boletos.size, nombre, vioIdentificacion, vm.admitiendo)

    // Lo que se lee: quién es y qué boletos.
    val quienEs: @Composable ColumnScope.() -> Unit = {
        Texto(
            if (entrada) "Confirma quién es" else "Confirma la salida",
            tamano = 22.sp,
            peso = FontWeight.Bold,
            modifier = Modifier.padding(vertical = 8.dp),
        )
        Texto(b.titular ?: "Sin nombre en el boleto", tamano = 20.sp, peso = FontWeight.SemiBold, maxLineas = 2)
        if (boletos.size > 1) {
            Texto("${boletos.size} boletos, una sola confirmación", color = piel.tintaSuave, modifier = Modifier.padding(top = 2.dp))
        }
        ReglasAdmision.resumenDeBoletos(boletos).forEach { linea ->
            Texto(linea, color = piel.tintaSuave, maxLineas = 3)
        }
        boletos.mapNotNull { it.nota?.takeIf { n -> n.isNotBlank() } }.distinct().forEach { n ->
            Texto("Revisa: $n", color = Color(0xFFFFB347), modifier = Modifier.padding(top = 6.dp))
        }
        Texto(
            "Si su identificación lo escribe distinto, corrige el nombre.",
            color = piel.tintaSuave,
            modifier = Modifier.padding(top = 10.dp, bottom = 4.dp),
        )
    }

    // Lo que se hace: nombre y «Vi su identificación».
    val campos: @Composable ColumnScope.() -> Unit = {
        OutlinedTextField(
            value = nombre,
            onValueChange = { nombre = it },
            modifier = Modifier.fillMaxWidth().heightIn(min = AlturaBoton),
            label = { Texto("Nombre en su identificación", color = piel.tintaSuave, maxLineas = 1) },
            singleLine = true,
            textStyle = TextStyle(color = piel.tinta, fontSize = 20.sp),
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words, imeAction = ImeAction.Done),
            shape = RoundedCornerShape(16.dp),
            colors = OutlinedTextFieldDefaults.colors(
                focusedBorderColor = piel.acento,
                unfocusedBorderColor = piel.borde,
                cursorColor = piel.acento,
            ),
        )
        Row(
            Modifier
                .fillMaxWidth()
                .heightIn(min = 56.dp)
                .toggleable(
                    value = vioIdentificacion,
                    role = Role.Checkbox,
                    onValueChange = { vioIdentificacion = it },
                ),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Checkbox(
                checked = vioIdentificacion,
                onCheckedChange = null,
                colors = CheckboxDefaults.colors(
                    checkedColor = piel.acento,
                    checkmarkColor = piel.fondo,
                    uncheckedColor = piel.tintaSuave,
                ),
            )
            Spacer(Modifier.width(10.dp))
            Texto("Vi su identificación", peso = FontWeight.SemiBold, tamano = 18.sp, maxLineas = 2)
        }
        vm.errorAdmision?.let { Texto(it, color = Color(0xFFFF8A80), modifier = Modifier.padding(bottom = 6.dp)) }
    }

    val acciones: @Composable ColumnScope.() -> Unit = {
        BotonGrande(
            etiqueta,
            onClick = { vm.admitir(nombre) },
            modifier = Modifier.semantics { if (motivo != null) stateDescription = motivo },
            habilitado = nombre.isNotBlank() && vioIdentificacion,
            cargando = vm.admitiendo,
            fondo = fondoDelModo(vm.modo),
            tinta = Color.White,
            alto = AlturaBotonPrincipal,
        )
        Spacer(Modifier.height(8.dp))
        BotonContorno("Cancelar", vm::cancelarAdmision, habilitado = !vm.admitiendo)
    }

    if (apaisado) {
        HojaInferior(onCerrar = vm::cancelarAdmision) {
            ConLetraAcotada(LETRA_TOPE_HOJA) {
                Row(horizontalArrangement = Arrangement.spacedBy(20.dp)) {
                    Column(Modifier.weight(1f)) { quienEs() }
                    Column(Modifier.weight(1f)) {
                        Spacer(Modifier.height(8.dp))
                        campos()
                        Spacer(Modifier.height(4.dp))
                        acciones()
                    }
                }
            }
        }
    } else {
        HojaInferior(
            onCerrar = vm::cancelarAdmision,
            // La tarea va fija al pie: con el teclado o letra grande siguen a la vista el campo, la casilla y el botón.
            pie = { ConLetraAcotada(LETRA_TOPE_HOJA) { campos(); acciones() } },
        ) {
            ConLetraAcotada(LETRA_TOPE_HOJA) { quienEs() }
        }
    }
}

/** Letra más grande que se dibuja en la hoja de admisión: con 2.0 el campo, la casilla y el botón no caben juntos (A6-PUERTA-01). */
private const val LETRA_TOPE_HOJA = 1.5f
