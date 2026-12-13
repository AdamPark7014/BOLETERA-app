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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Check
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
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import mx.boletera.mobile.data.*
import mx.boletera.mobile.ui.LocalPiel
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

// Los mismos tres tonos, claros: el destello de pantalla completa y el marco de la cámara.
private val VerdeDestello = Color(0xFF4ADE80)
private val RojoDestello = Color(0xFFFF4D4D)
private val AmbarDestello = Color(0xFFFFB347)

/**
 * Cuánto dura el veredicto: un PASE 2.5 s (4 s si trae algo que revisar); un aviso 4 s.
 * Un RECHAZO NO se cierra solo: se queda hasta que la persona de la puerta lo toca, para que nunca se pase de largo.
 */
internal fun duracionDelVeredicto(r: ResultadoPuerta): Long? = when (r) {
    is ResultadoPuerta.Pase -> if (!r.boleto.nota.isNullOrBlank()) 4000L else 2500L
    is ResultadoPuerta.Aviso -> 4000L
    is ResultadoPuerta.Rechazo -> null
}

/**
 * Destello de pantalla completa de ~300 ms con el color del resultado: se ve de reojo aunque la mirada esté en la fila.
 * No intercepta toques.
 */
@Composable
internal fun DestelloDeVeredicto(visible: VeredictoVisible?, modifier: Modifier = Modifier) {
    val alfa = remember { Animatable(0f) }
    val color = when (visible?.resultado) {
        is ResultadoPuerta.Pase -> VerdeDestello
        is ResultadoPuerta.Rechazo -> RojoDestello
        is ResultadoPuerta.Aviso -> AmbarDestello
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
 * Hoja grande verde «Pase» (titular y lugar), roja con el motivo o ámbar con un aviso. El pase y el aviso se cierran
 * solos; el rechazo se queda hasta que se toca («Toca para cerrar»). Cada resultado suena y vibra distinto (ver el
 * ViewModel).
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
        val (color, contenido) = when (val r = v.resultado) {
            is ResultadoPuerta.Pase -> VerdePase to r
            is ResultadoPuerta.Rechazo -> RojoRechazo to r
            is ResultadoPuerta.Aviso -> AmbarAviso to r
        }
        Column(
            Modifier
                .fillMaxWidth()
                .fillMaxHeight(alturaFraccion)
                .background(color, RoundedCornerShape(topStart = 32.dp, topEnd = 32.dp))
                .clickable(role = Role.Button, onClickLabel = "Cerrar") { onCerrar(v.id) }
                .navigationBarsPadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 24.dp, vertical = 28.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center,
        ) {
            when (contenido) {
                is ResultadoPuerta.Pase -> ContenidoDePase(contenido)
                is ResultadoPuerta.Rechazo -> ContenidoDeRechazo(contenido)
                is ResultadoPuerta.Aviso -> ContenidoDeAviso(contenido)
            }
            if (contenido is ResultadoPuerta.Rechazo) {
                Spacer(Modifier.height(16.dp))
                Texto("Toca para cerrar", color = Color.White, tamano = 18.sp, peso = FontWeight.SemiBold, alineacion = TextAlign.Center)
            }
        }
    }
}

/** El título grande se achica según su largo para que «REINGRESO» no se corte en un teléfono angosto. */
private fun tamanoDeTitulo(titulo: String, maximo: Int): Int = when {
    titulo.length <= 5 -> maximo
    titulo.length <= 8 -> (maximo * 0.78f).toInt()
    titulo.length <= 12 -> (maximo * 0.6f).toInt()
    else -> (maximo * 0.46f).toInt()
}

/** «Sin señal · validado en el teléfono»: una franja que dice cómo se validó este boleto. */
@Composable
private fun FranjaSinRed(firmaVerificada: Boolean) {
    Column(
        Modifier.fillMaxWidth().background(Color.Black.copy(alpha = 0.35f), RoundedCornerShape(14.dp)).padding(12.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Texto("Sin señal · validado en el teléfono", color = Color.White, peso = FontWeight.Bold, alineacion = TextAlign.Center)
        // Con la clave del boleto (solo el día del evento) la firma del QR sí se comprueba sin señal.
        Texto(
            if (firmaVerificada) "Firma del QR comprobada." else "No se pudo comprobar la firma del QR sin señal.",
            color = Color.White,
            alineacion = TextAlign.Center,
        )
    }
}

@Composable
private fun ContenidoDePase(r: ResultadoPuerta.Pase) {
    val b = r.boleto
    Monto(r.accion.titulo, tamano = tamanoDeTitulo(r.accion.titulo, 88).sp, color = Color.White, alineacion = TextAlign.Center)
    Spacer(Modifier.height(8.dp))
    Texto(
        b.titular ?: if (r.sinRed) "Sin datos del titular (sin señal)" else "Sin nombre en el boleto",
        color = Color.White,
        tamano = 30.sp,
        peso = FontWeight.Bold,
        alineacion = TextAlign.Center,
        maxLineas = 2,
    )
    if (!r.sinRed) {
        Spacer(Modifier.height(6.dp))
        Texto(b.lugar, color = Color.White, tamano = 24.sp, alineacion = TextAlign.Center, maxLineas = 2)
        b.tipo?.let { Texto(it, color = Color.White, tamano = 20.sp, alineacion = TextAlign.Center, maxLineas = 2) }
        b.funcion?.let { Texto(it, color = Color.White, tamano = 17.sp, alineacion = TextAlign.Center, maxLineas = 1) }
    } else {
        Texto("Boleto ${b.codigo}", color = Color.White, tamano = 20.sp, alineacion = TextAlign.Center)
    }
    if (!b.nota.isNullOrBlank()) {
        Spacer(Modifier.height(14.dp))
        Column(
            Modifier.fillMaxWidth().background(Color.Black.copy(alpha = 0.32f), RoundedCornerShape(16.dp)).padding(14.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Texto("Revisa antes de dejar pasar", color = Color.White, tamano = 16.sp)
            Texto(b.nota, color = Color.White, tamano = 21.sp, peso = FontWeight.Bold, alineacion = TextAlign.Center)
        }
    }
    if (r.sinRed) {
        Spacer(Modifier.height(14.dp))
        FranjaSinRed(r.firmaVerificada)
    }
}

@Composable
private fun ContenidoDeRechazo(r: ResultadoPuerta.Rechazo) {
    Monto(r.titulo, tamano = tamanoDeTitulo(r.titulo, 56).sp, color = Color.White, alineacion = TextAlign.Center)
    Spacer(Modifier.height(12.dp))
    Texto(r.detalle, color = Color.White, tamano = 26.sp, peso = FontWeight.Bold, alineacion = TextAlign.Center)
    r.consejo?.let {
        Spacer(Modifier.height(12.dp))
        Texto(it, color = Color.White, tamano = 19.sp, alineacion = TextAlign.Center)
    }
    r.codigo?.let {
        Spacer(Modifier.height(10.dp))
        Texto("Boleto $it", color = Color.White, tamano = 16.sp)
    }
    if (r.sinRed) {
        Spacer(Modifier.height(14.dp))
        FranjaSinRed(firmaVerificada = false)
    }
}

@Composable
private fun ContenidoDeAviso(r: ResultadoPuerta.Aviso) {
    Monto(r.titulo, tamano = tamanoDeTitulo(r.titulo, 48).sp, color = Color.White, alineacion = TextAlign.Center)
    Spacer(Modifier.height(12.dp))
    Texto(r.detalle, color = Color.White, tamano = 24.sp, peso = FontWeight.SemiBold, alineacion = TextAlign.Center)
}

// ───────────────────────── Historial de escaneos ─────────────────────────

/** Los últimos 20 escaneos: hora, resultado y de quién era. Sirve para revisar un veredicto que se pasó de largo. */
@Composable
internal fun HojaDeHistorial(vm: PuertaViewModel, onCerrar: () -> Unit) {
    val piel = LocalPiel.current
    HojaInferior(onCerrar = onCerrar) {
        Texto("Últimos escaneos", tamano = 22.sp, peso = FontWeight.Bold, modifier = Modifier.padding(vertical = 8.dp))
        if (vm.historial.isEmpty()) {
            Texto("Todavía no has escaneado nada en esta sesión.", color = piel.tintaSuave, modifier = Modifier.padding(bottom = 12.dp))
        }
        vm.historial.forEach { r ->
            val (color, titulo, detalle) = when (val x = r.resultado) {
                is ResultadoPuerta.Pase -> Triple(
                    piel.acento,
                    x.accion.titulo,
                    x.boleto.titular ?: if (x.sinRed) "Boleto ${x.boleto.codigo} · sin señal" else x.boleto.lugar,
                )
                is ResultadoPuerta.Rechazo -> Triple(Color(0xFFFF8A80), x.titulo, x.detalle)
                is ResultadoPuerta.Aviso -> Triple(Color(0xFFFFB347), x.titulo, x.detalle)
            }
            Row(
                Modifier.fillMaxWidth().padding(vertical = 6.dp).heightIn(min = 56.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(Modifier.size(14.dp).background(color, androidx.compose.foundation.shape.CircleShape))
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f)) {
                    Texto(titulo, peso = FontWeight.Bold, maxLineas = 1, color = color)
                    Texto(detalle, color = piel.tintaSuave, maxLineas = 2)
                }
                Spacer(Modifier.width(8.dp))
                Texto(horaCorta(isoDeMs(r.ms)), color = piel.tinta, maxLineas = 1)
            }
        }
        Spacer(Modifier.height(10.dp))
        BotonContorno("Cerrar", onCerrar)
    }
}

// ───────────────────────── En vivo ─────────────────────────

@Composable
internal fun EnVivoScreen(vm: PuertaViewModel) {
    when (val r = vm.enVivo) {
        CargaPersonal.Cargando -> EstadoCargando(texto = "Cargando el conteo…")
        is CargaPersonal.Falla -> EstadoError(r.error.mensaje, r.error.sinSenal, vm::refrescarEnVivo)
        is CargaPersonal.Listo -> ConteoEnVivo(r.datos, dentroAhora = vm.dentro ?: r.datos.dentro)
    }
}

/**
 * Conteo en vivo. Colores con significado y siempre los mismos: verde = dentro y entradas, azul = lo que falta por
 * entrar, ámbar = salidas. Las cifras llevan coma de millar (12,345).
 */
@Composable
private fun ConteoEnVivo(v: PuertaEnVivo, dentroAhora: Int) {
    val piel = LocalPiel.current
    val verde = piel.acento
    val azul = Color(0xFF7FC4FF)
    val ambar = Color(0xFFF2B54A)
    val avance = if (v.esperados > 0) (v.entraron.toFloat() / v.esperados).coerceIn(0f, 1f) else 0f
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.TopCenter) {
    Column(
        Modifier.widthIn(max = 720.dp).fillMaxHeight().verticalScroll(rememberScrollState()).padding(16.dp),
    ) {
        Column(
            Modifier.fillMaxWidth().background(piel.superficie, RoundedCornerShape(20.dp)).padding(20.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Texto("Dentro ahora", color = piel.tintaSuave, tamano = 18.sp)
            Monto(miles(dentroAhora), tamano = 96.sp, color = verde)
            Spacer(Modifier.height(8.dp))
            Box(Modifier.fillMaxWidth().height(14.dp).background(piel.borde, RoundedCornerShape(7.dp))) {
                Box(Modifier.fillMaxWidth(avance).fillMaxHeight().background(verde, RoundedCornerShape(7.dp)))
            }
            Spacer(Modifier.height(8.dp))
            Texto("Han entrado ${miles(v.entraron)} de ${miles(v.esperados)}", color = piel.tinta, tamano = 18.sp, alineacion = TextAlign.Center)
        }

        Spacer(Modifier.height(12.dp))
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Dato("Faltan por entrar", miles(v.faltan), azul, Modifier.weight(1f))
            Dato("Han salido", miles(v.salieron), ambar, Modifier.weight(1f))
        }
        Spacer(Modifier.height(12.dp))

        Column(Modifier.fillMaxWidth().background(piel.superficie, RoundedCornerShape(20.dp)).padding(16.dp)) {
            Texto("Entradas por minuto · últimos 10 min", color = piel.tintaSuave)
            Spacer(Modifier.height(10.dp))
            BarrasPorMinuto(v.porMinuto, verde)
            Spacer(Modifier.height(6.dp))
            Texto("${miles(v.ultimosDiezMin)} entradas en 10 minutos", color = piel.tinta)
        }

        if (v.porPuerta.isNotEmpty()) {
            Spacer(Modifier.height(12.dp))
            Column(Modifier.fillMaxWidth().background(piel.superficie, RoundedCornerShape(20.dp)).padding(16.dp)) {
                Texto("Por puerta", tamano = 20.sp, peso = FontWeight.Bold)
                v.porPuerta.forEach { p ->
                    FilaMonto("${p.nombre} · entraron ${miles(p.entraron)}", "${miles(p.dentro)} dentro")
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
        Monto(valor, tamano = 44.sp, color = color)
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

    Column(Modifier.fillMaxSize()) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp)) {
            InterruptorDeModo(vm, Modifier.fillMaxWidth(), sobreCamara = false)
            Spacer(Modifier.height(10.dp))
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedTextField(
                    value = vm.consulta,
                    onValueChange = { vm.consulta = it },
                    modifier = Modifier.weight(1f).heightIn(min = AlturaBoton),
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
        }

        when (val r = vm.busqueda) {
            null -> EstadoVacio(
                Icons.Outlined.PersonSearch,
                "¿No trae el teléfono?",
                "Busca por nombre, correo o código del boleto, confirma su identificación y déjalo pasar.",
                ambar,
            )
            CargaPersonal.Cargando -> EstadoCargando(texto = "Buscando…")
            is CargaPersonal.Falla -> EstadoError(r.error.mensaje, r.error.sinSenal, vm::buscar)
            is CargaPersonal.Listo -> {
                if (r.datos.isEmpty()) {
                    EstadoVacio(Icons.Outlined.Search, "Sin resultados", "Prueba con otro nombre o con el correo de la compra.", ambar)
                } else {
                    LazyColumn(
                        Modifier.fillMaxSize(),
                        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 4.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        items(r.datos, key = { it.id }) { b -> TarjetaDeBoleto(b, vm.modo) { vm.pedirAdmision(b) } }
                        item { Spacer(Modifier.height(12.dp)) }
                    }
                }
            }
        }
    }

    vm.porAdmitir?.let { b -> HojaDeAdmision(vm, b) }
}

@Composable
private fun TarjetaDeBoleto(b: PuertaBoletoBuscado, modo: ModoPuerta, onElegir: () -> Unit) {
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
        Texto(listOfNotNull(b.tipo, b.lugar).joinToString(" · "), color = piel.tintaSuave, maxLineas = 2)
        Texto("Código ${b.codigo}", color = piel.tintaSuave, maxLineas = 1)
        if (!b.nota.isNullOrBlank()) Texto("Revisa: ${b.nota}", color = Color(0xFFFFB347), modifier = Modifier.padding(top = 4.dp))
        Spacer(Modifier.height(12.dp))
        if (puede) {
            BotonGrande(
                if (modo == ModoPuerta.ENTRADA) "Dejar pasar" else "Registrar salida",
                onElegir,
                fondo = if (modo == ModoPuerta.ENTRADA) VerdePase else AmbarAviso,
                tinta = Color.White,
            )
        } else {
            // «Ya entró» o «Revendido»: el botón se ve y dice por qué no pasa, en rojo y sin poder tocarse.
            BotonGrande(
                b.motivoDeBloqueo(modo),
                onClick = {},
                habilitado = false,
                apagadoFondo = if (b.estado.uppercase() == "SOLD") null else RojoRechazo,
                apagadoTinta = if (b.estado.uppercase() == "SOLD") null else Color.White,
            )
        }
    }
}

/**
 * Confirmar la identidad. El nombre ya viene escrito con el del boleto (se puede corregir si su identificación lo
 * escribe distinto) y el botón solo se activa cuando se marca «Vi su identificación».
 */
@Composable
private fun HojaDeAdmision(vm: PuertaViewModel, b: PuertaBoletoBuscado) {
    val piel = LocalPiel.current
    var nombre by rememberSaveable(b.id) { mutableStateOf(b.nombreParaConfirmar) }
    var vioIdentificacion by rememberSaveable(b.id) { mutableStateOf(false) }
    val entrada = vm.modo == ModoPuerta.ENTRADA

    HojaInferior(onCerrar = vm::cancelarAdmision) {
        Texto(
            if (entrada) "Confirma quién es" else "Confirma la salida",
            tamano = 22.sp,
            peso = FontWeight.Bold,
            modifier = Modifier.padding(vertical = 8.dp),
        )
        Texto(b.titular ?: "Sin nombre en el boleto", tamano = 20.sp, peso = FontWeight.SemiBold, maxLineas = 2)
        Texto(listOfNotNull(b.tipo, b.lugar).joinToString(" · "), color = piel.tintaSuave)
        if (!b.nota.isNullOrBlank()) {
            Texto("Revisa: ${b.nota}", color = Color(0xFFFFB347), modifier = Modifier.padding(top = 6.dp))
        }
        Spacer(Modifier.height(14.dp))
        Texto("Nombre en su identificación (corrígelo si lo escribe distinto):", color = piel.tintaSuave)
        Spacer(Modifier.height(8.dp))
        OutlinedTextField(
            value = nombre,
            onValueChange = { nombre = it },
            modifier = Modifier.fillMaxWidth().heightIn(min = AlturaBoton),
            placeholder = { Texto("Nombre del titular", color = piel.tintaSuave) },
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
        Spacer(Modifier.height(10.dp))
        Row(
            Modifier
                .fillMaxWidth()
                .heightIn(min = 56.dp)
                .clickable(role = Role.Checkbox, onClickLabel = "Vi su identificación") { vioIdentificacion = !vioIdentificacion },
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
            Texto("Vi su identificación", peso = FontWeight.SemiBold, tamano = 18.sp)
        }
        vm.errorAdmision?.let { Texto(it, color = Color(0xFFFF8A80), modifier = Modifier.padding(top = 8.dp)) }
        Spacer(Modifier.height(14.dp))
        BotonGrande(
            if (entrada) "Dejar pasar" else "Registrar salida",
            onClick = { vm.admitir(nombre) },
            habilitado = nombre.isNotBlank() && vioIdentificacion,
            cargando = vm.admitiendo,
            fondo = if (entrada) VerdePase else AmbarAviso,
            tinta = Color.White,
            alto = AlturaBotonPrincipal,
        )
        Spacer(Modifier.height(10.dp))
        BotonContorno("Cancelar", vm::cancelarAdmision, habilitado = !vm.admitiendo)
    }
}
