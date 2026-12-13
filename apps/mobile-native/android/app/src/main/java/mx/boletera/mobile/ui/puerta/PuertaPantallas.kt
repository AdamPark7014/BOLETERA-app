package mx.boletera.mobile.ui.puerta

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.background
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
import androidx.compose.material.icons.outlined.PersonSearch
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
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

private val VerdePase = Color(0xFF15803D)
private val RojoRechazo = Color(0xFFB91C1C)
private val AmbarAviso = Color(0xFFB45309)

/** Cuánto dura la hoja: 2.5 s; 4 s si trae algo que la puerta debe revisar (credencial INAPAM…). */
internal fun duracionDelVeredicto(r: ResultadoPuerta): Long =
    if (r is ResultadoPuerta.Pase && !r.boleto.nota.isNullOrBlank()) 4000L else 2500L

/**
 * Hoja grande verde «Pase» (titular y lugar) o roja con el motivo. Se cierra sola; un toque la cierra antes.
 * Vibra distinto: un toque corto si pasa, tres largos si no.
 */
@Composable
internal fun VeredictoPuerta(
    visible: VeredictoVisible?,
    onCerrar: (Long) -> Unit,
    modifier: Modifier = Modifier,
) {
    val ctx = LocalContext.current
    // Se recuerda el último para que la hoja se vea mientras sale animada.
    var ultimo by remember { mutableStateOf<VeredictoVisible?>(null) }
    if (visible != null) ultimo = visible

    LaunchedEffect(visible?.id) {
        val v = visible ?: return@LaunchedEffect
        vibrarVeredicto(ctx, v.resultado)
        delay(duracionDelVeredicto(v.resultado))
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
                .fillMaxHeight(0.66f)
                .background(color, RoundedCornerShape(topStart = 32.dp, topEnd = 32.dp))
                .clickable(role = androidx.compose.ui.semantics.Role.Button, onClickLabel = "Cerrar") { onCerrar(v.id) }
                .navigationBarsPadding()
                .padding(horizontal = 24.dp, vertical = 28.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center,
        ) {
            when (contenido) {
                is ResultadoPuerta.Pase -> ContenidoDePase(contenido)
                is ResultadoPuerta.Rechazo -> ContenidoDeRechazo(contenido)
                is ResultadoPuerta.Aviso -> ContenidoDeAviso(contenido)
            }
        }
    }
}

@Composable
private fun ContenidoDePase(r: ResultadoPuerta.Pase) {
    val b = r.boleto
    Monto(r.accion.titulo, tamano = 88.sp, color = Color.White, alineacion = TextAlign.Center)
    Spacer(Modifier.height(8.dp))
    Texto(
        b.titular ?: "Sin nombre en el boleto",
        color = Color.White,
        tamano = 30.sp,
        peso = FontWeight.Bold,
        alineacion = TextAlign.Center,
        maxLineas = 2,
    )
    Spacer(Modifier.height(6.dp))
    Texto(b.lugar, color = Color.White, tamano = 24.sp, alineacion = TextAlign.Center)
    b.tipo?.let { Texto(it, color = Color.White.copy(alpha = 0.9f), tamano = 20.sp, alineacion = TextAlign.Center) }
    b.funcion?.let { Texto(it, color = Color.White.copy(alpha = 0.8f), tamano = 17.sp, alineacion = TextAlign.Center, maxLineas = 1) }
    if (!b.nota.isNullOrBlank()) {
        Spacer(Modifier.height(14.dp))
        Column(
            Modifier.fillMaxWidth().background(Color.Black.copy(alpha = 0.28f), RoundedCornerShape(16.dp)).padding(14.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Texto("Revisa antes de dejar pasar", color = Color.White.copy(alpha = 0.85f), tamano = 16.sp)
            Texto(b.nota, color = Color.White, tamano = 21.sp, peso = FontWeight.Bold, alineacion = TextAlign.Center)
        }
    }
}

@Composable
private fun ContenidoDeRechazo(r: ResultadoPuerta.Rechazo) {
    Monto(r.titulo, tamano = 56.sp, color = Color.White, alineacion = TextAlign.Center)
    Spacer(Modifier.height(12.dp))
    Texto(r.detalle, color = Color.White, tamano = 26.sp, peso = FontWeight.Bold, alineacion = TextAlign.Center)
    r.consejo?.let {
        Spacer(Modifier.height(12.dp))
        Texto(it, color = Color.White.copy(alpha = 0.92f), tamano = 19.sp, alineacion = TextAlign.Center)
    }
    r.codigo?.let {
        Spacer(Modifier.height(10.dp))
        Texto("Boleto $it", color = Color.White.copy(alpha = 0.8f), tamano = 16.sp)
    }
}

@Composable
private fun ContenidoDeAviso(r: ResultadoPuerta.Aviso) {
    Monto(r.titulo, tamano = 48.sp, color = Color.White, alineacion = TextAlign.Center)
    Spacer(Modifier.height(12.dp))
    Texto(r.detalle, color = Color.White, tamano = 24.sp, peso = FontWeight.SemiBold, alineacion = TextAlign.Center)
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

@Composable
private fun ConteoEnVivo(v: PuertaEnVivo, dentroAhora: Int) {
    val piel = LocalPiel.current
    val azul = Color(0xFF7FC4FF)
    val avance = if (v.esperados > 0) (v.entraron.toFloat() / v.esperados).coerceIn(0f, 1f) else 0f
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
    ) {
        Column(
            Modifier.fillMaxWidth().background(piel.superficie, RoundedCornerShape(20.dp)).padding(20.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Texto("Dentro ahora", color = piel.tintaSuave, tamano = 18.sp)
            Monto(dentroAhora.toString(), tamano = 96.sp, color = piel.acento)
            Spacer(Modifier.height(8.dp))
            Box(Modifier.fillMaxWidth().height(14.dp).background(piel.borde, RoundedCornerShape(7.dp))) {
                Box(Modifier.fillMaxWidth(avance).fillMaxHeight().background(azul, RoundedCornerShape(7.dp)))
            }
            Spacer(Modifier.height(8.dp))
            Texto("Han entrado ${v.entraron} de ${v.esperados}", color = piel.tinta, tamano = 18.sp)
        }

        Spacer(Modifier.height(12.dp))
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Dato("Faltan por entrar", v.faltan.toString(), azul, Modifier.weight(1f))
            Dato("Han salido", v.salieron.toString(), Color(0xFFF2B54A), Modifier.weight(1f))
        }
        Spacer(Modifier.height(12.dp))

        Column(Modifier.fillMaxWidth().background(piel.superficie, RoundedCornerShape(20.dp)).padding(16.dp)) {
            Texto("Entradas por minuto · últimos 10 min", color = piel.tintaSuave)
            Spacer(Modifier.height(10.dp))
            BarrasPorMinuto(v.porMinuto, piel.acento)
            Spacer(Modifier.height(6.dp))
            Texto("${v.ultimosDiezMin} entradas en 10 minutos", color = piel.tinta)
        }

        if (v.porPuerta.isNotEmpty()) {
            Spacer(Modifier.height(12.dp))
            Column(Modifier.fillMaxWidth().background(piel.superficie, RoundedCornerShape(20.dp)).padding(16.dp)) {
                Texto("Por puerta", tamano = 20.sp, peso = FontWeight.Bold)
                v.porPuerta.forEach { p ->
                    FilaMonto("${p.nombre} · entraron ${p.entraron}", "${p.dentro} dentro")
                }
            }
        }
        Spacer(Modifier.height(16.dp))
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
                        .background(if (puedeBuscar) ambar else ambar.copy(alpha = 0.3f), RoundedCornerShape(16.dp))
                        .tocable("Buscar", puedeBuscar) {
                            foco.clearFocus()
                            vm.buscar()
                        },
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(Icons.Outlined.Search, contentDescription = "Buscar", tint = Color(0xFF1A1205), modifier = Modifier.size(30.dp))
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
    val colorEstado = when (b.estado.uppercase()) {
        "SOLD" -> piel.acento
        "USED" -> Color(0xFFF2B54A)
        else -> Color(0xFFFFB347)
    }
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
            Pastilla(b.estadoLegible, colorEstado)
        }
        Spacer(Modifier.height(4.dp))
        Texto(listOfNotNull(b.tipo, b.lugar).joinToString(" · "), color = piel.tintaSuave, maxLineas = 2)
        Texto("Código ${b.codigo}", color = piel.tintaSuave)
        if (!b.nota.isNullOrBlank()) Texto("Revisa: ${b.nota}", color = Color(0xFFFFB347), modifier = Modifier.padding(top = 4.dp))
        Spacer(Modifier.height(12.dp))
        BotonGrande(
            if (modo == ModoPuerta.ENTRADA) "Dejar pasar" else "Registrar salida",
            onElegir,
            fondo = if (modo == ModoPuerta.ENTRADA) Color(0xFF15803D) else AmbarAviso,
            tinta = Color.White,
        )
    }
}

/** Confirmar la identidad: se escribe el nombre como aparece en su identificación. */
@Composable
private fun HojaDeAdmision(vm: PuertaViewModel, b: PuertaBoletoBuscado) {
    val piel = LocalPiel.current
    var nombre by rememberSaveable(b.id) { mutableStateOf("") }
    val entrada = vm.modo == ModoPuerta.ENTRADA

    HojaInferior(onCerrar = vm::cancelarAdmision) {
        Texto(
            if (entrada) "Confirma quién es" else "Confirma la salida",
            tamano = 22.sp,
            peso = FontWeight.Bold,
            modifier = Modifier.padding(vertical = 8.dp),
        )
        Texto(b.titular ?: "Sin nombre en el boleto", tamano = 20.sp, peso = FontWeight.SemiBold)
        Texto(listOfNotNull(b.tipo, b.lugar).joinToString(" · "), color = piel.tintaSuave)
        if (!b.nota.isNullOrBlank()) {
            Texto("Revisa: ${b.nota}", color = Color(0xFFFFB347), modifier = Modifier.padding(top = 6.dp))
        }
        Spacer(Modifier.height(14.dp))
        Texto("Pide una identificación y escribe el nombre como aparece en el boleto.", color = piel.tintaSuave)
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
        vm.errorAdmision?.let { Texto(it, color = Color(0xFFFF8A80), modifier = Modifier.padding(top = 8.dp)) }
        Spacer(Modifier.height(14.dp))
        BotonGrande(
            if (entrada) "Dejar pasar" else "Registrar salida",
            onClick = { vm.admitir(nombre) },
            habilitado = nombre.isNotBlank(),
            cargando = vm.admitiendo,
            fondo = if (entrada) VerdePase else AmbarAviso,
            tinta = Color.White,
            alto = AlturaBotonPrincipal,
        )
        Spacer(Modifier.height(10.dp))
        BotonContorno("Cancelar", vm::cancelarAdmision, habilitado = !vm.admitiendo)
    }
}
