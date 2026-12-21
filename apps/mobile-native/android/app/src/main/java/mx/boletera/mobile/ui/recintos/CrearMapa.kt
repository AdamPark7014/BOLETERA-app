package mx.boletera.mobile.ui.recintos

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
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
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.LimitesAforo
import mx.boletera.mobile.data.PlantillaMapa
import mx.boletera.mobile.data.TipoPlano
import mx.boletera.mobile.ui.LocalBt
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comprador.rememberDictado
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.CampoBT
import mx.boletera.mobile.ui.comun.DatosFila
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.GrupoBT
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.Radio
import mx.boletera.mobile.ui.comun.Tipo
import mx.boletera.mobile.ui.comun.seminegrita
import mx.boletera.mobile.ui.v4.V4Dim
import mx.boletera.mobile.ui.v4.V4BarraAdmin

/* Las tres maneras de crear el mapa de un recinto: plantilla, descripción (escrita o dictada) y foto o PDF de un plano. */

/** El menú de entrada. `reemplaza` = el recinto ya tiene mapa y lo que se elija lo sustituye (se confirma antes). */
@Composable
fun CrearMapaMenu(
    reemplaza: Boolean,
    onPlantilla: () -> Unit,
    onDescribir: () -> Unit,
    onPlano: () -> Unit,
    onAtras: (() -> Unit)?,
    nombre: String,
) {
    val piel = LocalPiel.current
    Column(Modifier.fillMaxSize().background(piel.fondo)) {
        V4BarraAdmin(if (reemplaza) "Otro mapa" else "Crear el mapa", subtitulo = nombre, onAtras = onAtras)
        Column(
            Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = V4Dim.Pad),
            verticalArrangement = Arrangement.spacedBy(Esp.M),
        ) {
            Text(
                if (reemplaza) "Elige cómo armar el nuevo mapa. Antes de reemplazar el actual te pedimos confirmar; lo de hoy queda en el historial para deshacer."
                else "Este recinto todavía no tiene mapa. Elige cómo armarlo: después lo ajustas con la IA.",
                style = Tipo.Cuerpo, color = piel.tintaSuave,
            )
            GrupoBT(
                filas = listOf(
                    DatosFila("Desde una plantilla", Ph.SquaresFour, "Arena, teatro, estadio o festival", onClick = onPlantilla),
                    DatosFila("Descríbela con IA", Ph.Sparkle, "Escribe o dicta cómo es la sala", onClick = onDescribir),
                    DatosFila("Foto o PDF de un plano", Ph.Camera, "La IA lee las zonas del dibujo", onClick = onPlano),
                ),
            )
        }
    }
}

/* ── Plantilla ── */

/** Plantilla y «Descríbela» arman el mapa en VISTA PREVIA: el servidor no guarda nada hasta que se confirma. */
private const val AVISO_VISTA_PREVIA = "Verás el mapa nuevo como propuesta. No se guarda hasta que lo confirmes."
private const val AVISO_VISTA_PREVIA_REEMPLAZA = "Verás el mapa nuevo como propuesta. El mapa de hoy no cambia hasta que lo confirmes."

@Composable
fun CrearMapaPlantilla(vm: EditorVM, reemplaza: Boolean, onAtras: () -> Unit) {
    val piel = LocalPiel.current
    var elegida by rememberSaveable { mutableStateOf(PlantillaMapa.TEATRO.clave) }
    var aforo by rememberSaveable { mutableStateOf(FormatoEquipo.entero(PlantillaMapa.TEATRO.aforoSugerido)) }
    var error by rememberSaveable { mutableStateOf<String?>(null) }
    val plantilla = PlantillaMapa.entries.first { it.clave == elegida }

    Column(Modifier.fillMaxSize().background(piel.fondo)) {
        V4BarraAdmin("Plantilla", subtitulo = "Un punto de partida real", onAtras = onAtras.takeIf { vm.ocupado == null })
        if (vm.ocupado != null) {
            Ocupado(vm)
            return@Column
        }
        Column(
            Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = V4Dim.Pad),
            verticalArrangement = Arrangement.spacedBy(Esp.M),
        ) {
            PlantillaMapa.entries.forEach { p ->
                OpcionTarjeta(p.nombre, p.detalle, p.clave == elegida) {
                    elegida = p.clave
                    aforo = FormatoEquipo.entero(p.aforoSugerido)
                    error = null
                }
            }
            CampoBT(
                aforo, { aforo = it.filter { c -> c.isDigit() || c == ',' || c == ' ' }; error = null }, "Lugares",
                error = error, ayuda = "Sugerido para ${plantilla.nombre.lowercase()}: ${FormatoEquipo.entero(plantilla.aforoSugerido)}. Puedes cambiarlo.",
                teclado = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Done),
            )
            AvisoLinea(if (reemplaza) AVISO_VISTA_PREVIA_REEMPLAZA else AVISO_VISTA_PREVIA)
            vm.falla?.let { AvisoLinea(it.mensaje, peligro = true) }
        }
        Box(Modifier.fillMaxWidth().padding(horizontal = V4Dim.Pad, vertical = Esp.M)) {
            BotonBT("Ver cómo queda", {
                val n = LimitesAforo.leer(aforo)
                if (n == null) error = LimitesAforo.mensaje() else vm.aplicarPlantilla(plantilla, n)
            })
        }
    }
}

/** Una opción a elegir (radio) en forma de tarjeta de 56 dp o más. */
@Composable
fun OpcionTarjeta(titulo: String, detalle: String?, elegida: Boolean, onClick: () -> Unit) {
    val piel = LocalPiel.current
    val forma = RoundedCornerShape(Radio.Tarjeta)
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 64.dp)
            .clip(forma)
            .background(piel.superficie)
            .border(BorderStroke(if (elegida) 2.dp else 1.dp, if (elegida) piel.acento else piel.borde), forma)
            .clickable(onClick = onClick, role = Role.RadioButton)
            .semantics { selected = elegida }
            .padding(Esp.M),
        horizontalArrangement = Arrangement.spacedBy(Esp.M),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(titulo, style = Tipo.Cuerpo.seminegrita(), color = piel.tinta)
            if (detalle != null) Text(detalle, style = Tipo.Secundario, color = piel.tintaSuave)
        }
        if (elegida) Icon(Ph.CheckCircleFill, "Elegida", tint = piel.acento, modifier = Modifier.size(24.dp))
    }
}

@Composable
private fun Ocupado(vm: EditorVM) {
    val p = vm.pensando
    Column(Modifier.fillMaxSize().padding(V4Dim.Pad), verticalArrangement = Arrangement.Center) {
        if (p != null) PensandoRec(p.texto, p.desdeMs, alCancelar = vm::cancelarTrabajo)
        val prog = vm.progresoDescarga
        if (prog != null && prog.first > 0) {
            Spacer(Modifier.height(Esp.M))
            CargandoRec("Recibiendo el mapa nuevo", prog.first, prog.second)
        }
    }
}

/* ── Describir ── */

private val EJEMPLOS = listOf(
    "Teatro de 800 lugares con platea, balcón y dos palcos laterales",
    "Arena para 5,000 con pista al centro y gradas alrededor",
    "Festival al aire libre de 3,000 personas de pie con zona VIP",
)

@Composable
fun CrearMapaDescribir(vm: EditorVM, reemplaza: Boolean, onAtras: () -> Unit) {
    val piel = LocalPiel.current
    var texto by rememberSaveable { mutableStateOf("") }
    var error by rememberSaveable { mutableStateOf<String?>(null) }
    var sinDictado by remember { mutableStateOf(false) }
    val dictar = rememberDictado(
        onTexto = { dicho -> texto = (texto.trim() + " " + dicho).trim().take(1500); error = null },
        noDisponible = { sinDictado = true },
    )

    Column(Modifier.fillMaxSize().background(piel.fondo)) {
        V4BarraAdmin("Descríbela", subtitulo = "La IA entiende la sala y el motor la dibuja", onAtras = onAtras.takeIf { vm.ocupado == null })
        if (vm.ocupado != null) {
            Ocupado(vm)
            return@Column
        }
        Column(
            Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = V4Dim.Pad),
            verticalArrangement = Arrangement.spacedBy(Esp.M),
        ) {
            CampoLargo(
                valor = texto, onCambio = { texto = it.take(1500); error = null },
                etiqueta = "Cuenta cómo es la sala: tipo, lugares, zonas y nombres.",
                minAlto = 140.dp, error = error, alDictar = dictar,
            )
            if (sinDictado) AvisoLinea("Este teléfono no tiene dictado por voz. Escribe la descripción con el teclado.")
            Text("Ejemplos", style = Tipo.Secundario, color = piel.tintaSuave)
            FlujoChips(EJEMPLOS) { texto = it; error = null }
            AvisoLinea(if (reemplaza) AVISO_VISTA_PREVIA_REEMPLAZA else AVISO_VISTA_PREVIA)
            vm.falla?.let { AvisoLinea(it.mensaje, peligro = true) }
        }
        Box(Modifier.fillMaxWidth().padding(horizontal = V4Dim.Pad, vertical = Esp.M)) {
            BotonBT("Crear con IA", {
                if (texto.trim().length < 8) error = "Cuéntanos un poco más: tipo de sala y cuántos lugares."
                else vm.describirSala(texto.trim())
            }, icono = Ph.Sparkle)
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun FlujoChips(opciones: List<String>, onElegir: (String) -> Unit) {
    val bt = LocalBt.current
    val piel = LocalPiel.current
    FlowRow(horizontalArrangement = Arrangement.spacedBy(Esp.S), verticalArrangement = Arrangement.spacedBy(Esp.S)) {
        opciones.forEach { o ->
            Box(
                Modifier
                    .heightIn(min = 48.dp)
                    .clip(RoundedCornerShape(Radio.Chip))
                    .background(bt.surface3)
                    .clickable(onClickLabel = "Usar este ejemplo") { onElegir(o) }
                    .padding(horizontal = Esp.M, vertical = Esp.S),
                contentAlignment = Alignment.CenterStart,
            ) { Text(o, style = Tipo.Secundario, color = piel.tinta) }
        }
    }
}

/** Texto largo con micrófono: el dictado del sistema. Etiqueta fija arriba (no flotante) para que quepa la frase de ayuda. */
@Composable
fun CampoLargo(
    valor: String,
    onCambio: (String) -> Unit,
    etiqueta: String,
    minAlto: androidx.compose.ui.unit.Dp,
    modifier: Modifier = Modifier,
    error: String? = null,
    alDictar: (() -> Unit)? = null,
) {
    val piel = LocalPiel.current
    val forma = RoundedCornerShape(Radio.Campo)
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Esp.Mini + 2.dp)) {
        Text(etiqueta, style = Tipo.Secundario, color = piel.tintaSuave)
        Box(
            Modifier
                .fillMaxWidth()
                .heightIn(min = minAlto)
                .clip(forma)
                .background(piel.superficie)
                .border(BorderStroke(if (error != null) 2.dp else 1.dp, if (error != null) piel.peligro else piel.tintaSuave.copy(alpha = 0.4f)), forma)
                .padding(Esp.M),
        ) {
            BasicTextField(
                value = valor,
                onValueChange = onCambio,
                textStyle = Tipo.Cuerpo.copy(color = piel.tinta),
                cursorBrush = SolidColor(piel.acento),
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Default),
                modifier = Modifier.fillMaxWidth().padding(end = if (alDictar != null) 48.dp else 0.dp).heightIn(min = minAlto - Esp.L),
            )
            if (alDictar != null) {
                Box(Modifier.align(Alignment.TopEnd)) { BotonIcono(Ph.Microphone, "Dictar con la voz", onClick = alDictar) }
            }
        }
        if (error != null) Text(error, style = Tipo.Secundario, color = piel.peligro)
    }
}

/* ── Foto o PDF de un plano ── */

@Composable
fun CrearMapaPlano(vm: EditorVM, onAtras: () -> Unit) {
    val piel = LocalPiel.current
    var plano by remember { mutableStateOf<PlanoElegido?>(null) }
    var preparando by remember { mutableStateOf(false) }
    var errorArchivo by remember { mutableStateOf<String?>(null) }
    var aforo by rememberSaveable { mutableStateOf("") }
    var errorAforo by rememberSaveable { mutableStateOf<String?>(null) }
    var notas by rememberSaveable { mutableStateOf("") }
    var sinDictado by remember { mutableStateOf(false) }
    val dictar = rememberDictado(
        onTexto = { dicho -> notas = (notas.trim() + " " + dicho).trim().take(1500) },
        noDisponible = { sinDictado = true },
    )
    val selectores = rememberSelectoresDePlano(
        alElegir = { plano = it; errorArchivo = null },
        alFallar = { errorArchivo = it },
        alPreparar = { preparando = it },
    )

    Column(Modifier.fillMaxSize().background(piel.fondo)) {
        V4BarraAdmin("Desde un plano", subtitulo = "Foto, captura o PDF del recinto", onAtras = onAtras.takeIf { vm.ocupado == null })
        if (vm.ocupado != null) {
            Ocupado(vm)
            return@Column
        }
        Column(
            Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = V4Dim.Pad),
            verticalArrangement = Arrangement.spacedBy(Esp.M),
        ) {
            val p = plano
            if (p == null) {
                Text("Fotografía el plano en papel, elige una imagen o un PDF. La IA lee las zonas y el motor dibuja el mapa con el aforo exacto que le des.", style = Tipo.Cuerpo, color = piel.tintaSuave)
                BotonBT("Tomar foto", selectores.tomarFoto, estilo = EstiloBoton.Secundario, icono = Ph.Camera, habilitado = !preparando)
                BotonBT("Elegir de la galería", selectores.galeria, estilo = EstiloBoton.Secundario, icono = Ph.MapTrifold, habilitado = !preparando)
                BotonBT("Elegir un PDF o archivo", selectores.archivo, estilo = EstiloBoton.Secundario, icono = Ph.FileText, habilitado = !preparando)
                if (preparando) Text("Preparando el archivo…", style = Tipo.Secundario, color = piel.tintaSuave)
            } else {
                TarjetaPlano(p, onQuitar = { plano = null })
                CampoBT(
                    aforo, { aforo = it.filter { c -> c.isDigit() || c == ',' || c == ' ' }; errorAforo = null }, "¿Cuántos lugares tiene?",
                    error = errorAforo, ayuda = "De ${FormatoEquipo.entero(LimitesAforo.MINIMO)} a ${FormatoEquipo.entero(LimitesAforo.MAXIMO)}. El mapa queda con este aforo exacto.",
                    teclado = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Next),
                )
                CampoLargo(
                    valor = notas, onCambio = { notas = it.take(1500) }, etiqueta = "Notas para la IA (opcional)",
                    minAlto = 96.dp, alDictar = dictar,
                )
                if (sinDictado) AvisoLinea("Este teléfono no tiene dictado por voz. Escribe las notas con el teclado.")
            }
            errorArchivo?.let { AvisoLinea(it, peligro = true) }
            vm.falla?.let { AvisoLinea(it.mensaje, peligro = true) }
        }
        if (plano != null) {
            Box(Modifier.fillMaxWidth().padding(horizontal = V4Dim.Pad, vertical = Esp.M)) {
                BotonBT("Leer el plano", {
                    val n = LimitesAforo.leer(aforo)
                    if (n == null) errorAforo = LimitesAforo.mensaje()
                    else plano?.let { vm.leerPlano(it.urlDeDatos(), n, notas) }
                }, icono = Ph.Sparkle)
            }
        }
    }
}

@Composable
private fun TarjetaPlano(p: PlanoElegido, onQuitar: () -> Unit) {
    val piel = LocalPiel.current
    val tipo = if (p.tipo == TipoPlano.PDF) "PDF" else "Imagen"
    TarjetaRec {
        Row(Modifier.padding(Esp.M), horizontalArrangement = Arrangement.spacedBy(Esp.M), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(width = 96.dp, height = 72.dp).clip(RoundedCornerShape(Radio.Campo)).background(LocalBt.current.surface3), contentAlignment = Alignment.Center) {
                val b = p.vistaPrevia
                if (b != null) Image(b.asImageBitmap(), "Vista previa del plano", contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
                else Icon(Ph.FileText, null, tint = LocalBt.current.text3)
            }
            Column(Modifier.weight(1f)) {
                Text(p.nombre, style = Tipo.Cuerpo.seminegrita(), color = piel.tinta, maxLines = 2)
                Text("$tipo · ${formatoMB(p.peso)}", style = Tipo.Secundario, color = piel.tintaSuave)
            }
            BotonBT("Quitar", onQuitar, estilo = EstiloBoton.Texto, anchoCompleto = false)
        }
    }
}
