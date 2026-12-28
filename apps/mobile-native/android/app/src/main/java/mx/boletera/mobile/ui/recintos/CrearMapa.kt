package mx.boletera.mobile.ui.recintos

import mx.boletera.mobile.ui.v4.V4IconoModulo
import mx.boletera.mobile.ui.v4.v4FondoDeModulo
import mx.boletera.mobile.data.Aparato
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.LimitesAforo
import mx.boletera.mobile.data.PlantillaMapa
import mx.boletera.mobile.data.TipoPlano
import mx.boletera.mobile.ui.comprador.rememberDictado
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.v4.LocalV4
import mx.boletera.mobile.ui.v4.V4BarraAdmin
import mx.boletera.mobile.ui.v4.V4CampoForm
import mx.boletera.mobile.ui.v4.V4Dim
import mx.boletera.mobile.ui.v4.V4EstiloBoton
import mx.boletera.mobile.ui.v4.V4Gl
import mx.boletera.mobile.ui.v4.V4Icono
import mx.boletera.mobile.ui.v4.V4IconoVector
import mx.boletera.mobile.ui.v4.V4Letra
import mx.boletera.mobile.ui.v4.V4Oro
import mx.boletera.mobile.ui.v4.V4PieDeCrear
import mx.boletera.mobile.ui.v4.V4Tarjeta
import mx.boletera.mobile.ui.v4.v4Desplazable

/* Las tres maneras de crear el mapa de un recinto: plantilla, descripción (escrita o dictada) y foto o PDF de un plano (maquetas 124 a 129). */

/** Una de las tres entradas de «Crear el mapa»: cuadro de ícono con su tono, título, frase y flecha. */
@Composable
private fun EntradaDeMapa(
    titulo: String,
    detalle: String,
    icono: ImageVector,
    tinte: Color,
    fondo: Color,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    extra: (@Composable () -> Unit)? = null,
) {
    val c = LocalV4.current
    V4Tarjeta(modifier.fillMaxWidth(), radio = V4Dim.RXl, onClick = onClick, etiquetaDeToque = titulo, relleno = androidx.compose.foundation.layout.PaddingValues(18.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(16.dp), verticalAlignment = Alignment.CenterVertically) {
            CuadroDeIcono(icono, tinte, fondo, tam = 56.dp)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(titulo, style = V4Letra.Section, color = c.tx)
                Text(detalle, style = V4Letra.Label, color = c.tx2)
            }
            V4Icono(V4Gl.CaretRight, c.tx3, tam = 18.dp)
        }
        if (extra != null) {
            Spacer(Modifier.height(14.dp))
            extra()
        }
    }
}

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
    val c = LocalV4.current
    Column(Modifier.fillMaxSize().v4FondoDeModulo(c.bg)) {
        BarraRec(if (reemplaza) "Otro mapa" else "Crear el mapa", subtitulo = nombre, onAtras = onAtras)
        Column(
            Modifier.weight(1f).v4Desplazable().padding(horizontal = V4Dim.Pad).padding(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Text(
                if (reemplaza) "Elige cómo armarlo. Antes de reemplazar el de hoy te pedimos confirmar, y puedes deshacer."
                else "Este recinto todavía no tiene mapa. Elige cómo armarlo: después lo ajustas con la IA.",
                style = V4Letra.Body, color = c.tx2,
            )
            EntradaDeMapa("Foto o PDF de un plano", "La IA lee las zonas del dibujo", Ph.Camera, c.info, c.infoBg, onPlano)
            EntradaDeMapa("Descríbelo con IA", "Escribe o dicta cómo es la sala", Ph.Sparkle, c.goldText, if (c.oscuro) V4Oro.C300.copy(alpha = 0.16f) else V4Oro.C100, onDescribir)
            EntradaDeMapa(
                "Desde una plantilla", "Arena, teatro, estadio o festival", Ph.SquaresFour, c.ok, c.okBg, onPlantilla,
                extra = {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        PlantillaMapa.entries.forEach { p ->
                            Box(
                                Modifier.weight(1f).heightIn(min = 36.dp).clip(RoundedCornerShape(V4Dim.RSm)).background(c.bg2),
                                contentAlignment = Alignment.Center,
                            ) { Text(p.nombre, style = V4Letra.Meta, color = c.tx2, maxLines = 1, overflow = TextOverflow.Ellipsis) }
                        }
                    }
                },
            )
        }
    }
}

/* ── Plantilla ── */

/** Plantilla y «Descríbela» arman el mapa en VISTA PREVIA: el servidor no guarda nada hasta que se confirma. */
private const val AVISO_VISTA_PREVIA = "Verás el mapa nuevo como propuesta. No se guarda hasta que lo confirmes."
private const val AVISO_VISTA_PREVIA_REEMPLAZA = "Verás el mapa nuevo como propuesta. El mapa de hoy no cambia hasta que lo confirmes."

/** El ícono a color de cada plantilla: los mismos de las categorías de la cartelera. */
private fun iconoDePlantilla(p: PlantillaMapa): String = when (p) {
    PlantillaMapa.ARENA -> "musica"
    PlantillaMapa.TEATRO -> "teatro"
    PlantillaMapa.ESTADIO -> "deportes"
    PlantillaMapa.FESTIVAL -> "festivales"
}

/** Una opción a elegir (radio) en forma de tarjeta: elegida = filo y baño champaña. */
@Composable
fun OpcionTarjeta(titulo: String, detalle: String?, elegida: Boolean, icono: String? = null, onClick: () -> Unit) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(V4Dim.RLg)
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 68.dp)
            .clip(forma)
            .background(c.card)
            .border(1.dp, c.line2, forma)
            .elegidoRec(elegida, c.oscuro, forma)
            .clickable(onClick = onClick, role = Role.RadioButton)
            .semantics { selected = elegida }
            .padding(horizontal = 18.dp, vertical = 12.dp),
        horizontalArrangement = Arrangement.spacedBy(14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (icono != null) V4IconoModulo(icono, tam = 44.dp)
        Column(Modifier.weight(1f)) {
            Text(titulo, style = V4Letra.Strong, color = c.tx)
            if (detalle != null) Text(detalle, style = V4Letra.Label, color = c.tx2)
        }
        if (elegida) V4Icono(V4Gl.CheckCircleFill, if (c.oscuro) V4Oro.C300 else V4Oro.C600, tam = 24.dp, descripcion = "Elegida")
    }
}

@Composable
fun CrearMapaPlantilla(vm: EditorVM, reemplaza: Boolean, onAtras: () -> Unit) {
    val c = LocalV4.current
    var elegida by rememberSaveable { mutableStateOf(PlantillaMapa.TEATRO.clave) }
    var aforo by rememberSaveable { mutableStateOf(FormatoEquipo.entero(PlantillaMapa.TEATRO.aforoSugerido)) }
    var error by rememberSaveable { mutableStateOf<String?>(null) }
    val plantilla = PlantillaMapa.entries.first { it.clave == elegida }

    Column(Modifier.fillMaxSize().v4FondoDeModulo(c.bg)) {
        BarraRec("Plantilla", subtitulo = "Un punto de partida real", onAtras = onAtras.takeIf { vm.ocupado == null })
        if (vm.ocupado != null) {
            Ocupado(vm, "La IA está armando la plantilla…")
            return@Column
        }
        Column(
            Modifier.weight(1f).v4Desplazable().padding(horizontal = V4Dim.Pad).padding(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            PlantillaMapa.entries.forEach { p ->
                OpcionTarjeta(p.nombre, p.detalle, p.clave == elegida, icono = iconoDePlantilla(p)) {
                    elegida = p.clave
                    aforo = FormatoEquipo.entero(p.aforoSugerido)
                    error = null
                }
            }
            V4CampoForm(
                valor = aforo, onCambio = { aforo = it.filter { ch -> ch.isDigit() || ch == ',' || ch == ' ' }; error = null },
                etiqueta = "Lugares", error = error,
                ayuda = "Sugerido para ${plantilla.nombre.lowercase()}: ${FormatoEquipo.entero(plantilla.aforoSugerido)}. Puedes cambiarlo.",
                teclado = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Done),
                modifier = Modifier.padding(top = 4.dp),
            )
            AvisoLinea(if (reemplaza) AVISO_VISTA_PREVIA_REEMPLAZA else AVISO_VISTA_PREVIA)
            vm.falla?.let { AvisoLinea(it.mensaje, peligro = true) }
        }
        V4PieDeCrear {
            BotonRec("Ver cómo queda", {
                val n = LimitesAforo.leer(aforo)
                if (n == null) error = LimitesAforo.mensaje() else vm.aplicarPlantilla(plantilla, n)
            })
        }
    }
}

/** Mientras la IA o el motor trabajan: dice qué hace, cuántos segundos lleva y deja cancelar. Nunca una barra inventada. */
@Composable
private fun Ocupado(vm: EditorVM, titulo: String) {
    val c = LocalV4.current
    val p = vm.pensando
    Column(Modifier.fillMaxSize().padding(V4Dim.Pad), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
        Text(titulo, style = V4Letra.Section, color = c.tx, textAlign = TextAlign.Center)
        Spacer(Modifier.height(14.dp))
        if (p != null) PensandoRec(p.texto, p.desdeMs, alCancelar = vm::cancelarTrabajo)
        val prog = vm.progresoDescarga
        if (prog != null && prog.first > 0) {
            Spacer(Modifier.height(16.dp))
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
    val c = LocalV4.current
    var texto by rememberSaveable { mutableStateOf("") }
    var error by rememberSaveable { mutableStateOf<String?>(null) }
    var sinDictado by remember { mutableStateOf(false) }
    val dictar = rememberDictado(
        onTexto = { dicho -> texto = (texto.trim() + " " + dicho).trim().take(1500); error = null },
        noDisponible = { sinDictado = true },
    )

    Column(Modifier.fillMaxSize().v4FondoDeModulo(c.bg)) {
        BarraRec("Describe la sala", onAtras = onAtras.takeIf { vm.ocupado == null })
        if (vm.ocupado != null) {
            Ocupado(vm, "La IA está dibujando la sala…")
            return@Column
        }
        Column(
            Modifier.weight(1f).v4Desplazable().padding(horizontal = V4Dim.Pad).padding(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            CampoLargo(
                valor = texto, onCambio = { texto = it.take(1500); error = null },
                etiqueta = "Tipo, lugares, zonas y nombres",
                minAlto = 140.dp, error = error, alDictar = dictar,
            )
            if (sinDictado) AvisoLinea("Este ${Aparato.nombre} no tiene dictado por voz. Escribe la descripción con el teclado.")
            Text("Ejemplos", style = V4Letra.LabelStrong, color = c.tx2, modifier = Modifier.padding(top = 4.dp))
            EJEMPLOS.forEach { ejemplo ->
                V4Tarjeta(Modifier.fillMaxWidth(), radio = V4Dim.RLg, onClick = { texto = ejemplo; error = null }, etiquetaDeToque = "Usar este ejemplo", relleno = androidx.compose.foundation.layout.PaddingValues(horizontal = 18.dp, vertical = 14.dp)) {
                    Text(ejemplo, style = V4Letra.Body, color = c.tx)
                }
            }
            AvisoLinea(if (reemplaza) AVISO_VISTA_PREVIA_REEMPLAZA else AVISO_VISTA_PREVIA)
            vm.falla?.let { AvisoLinea(it.mensaje, peligro = true) }
        }
        V4PieDeCrear {
            BotonRec("Crear con IA", {
                if (texto.trim().length < 8) error = "Cuéntanos un poco más: tipo de sala y cuántos lugares."
                else vm.describirSala(texto.trim())
            }, icono = Ph.Sparkle)
        }
    }
}

/** Texto largo con micrófono: el dictado del sistema. Etiqueta fija arriba (no flotante) para que quepa la frase de ayuda. */
@Composable
fun CampoLargo(
    valor: String,
    onCambio: (String) -> Unit,
    etiqueta: String,
    minAlto: Dp,
    modifier: Modifier = Modifier,
    error: String? = null,
    alDictar: (() -> Unit)? = null,
) {
    val lineas = (minAlto.value / 30f).toInt().coerceIn(3, 8)
    V4CampoForm(
        valor = valor, onCambio = onCambio, etiqueta = etiqueta, modifier = modifier.fillMaxWidth(), error = error,
        lineas = lineas, lineasMax = 12,
        teclado = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Default),
        derechaDeEtiqueta = if (alDictar != null) {
            { BotonRedondoRec(Ph.Microphone, "Dictar con la voz", alDictar, tam = 40.dp) }
        } else null,
    )
}

/* ── Foto o PDF de un plano ── */

@Composable
fun CrearMapaPlano(vm: EditorVM, onAtras: () -> Unit, onDescribir: () -> Unit = {}) {
    val c = LocalV4.current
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

    Column(Modifier.fillMaxSize().v4FondoDeModulo(c.bg)) {
        BarraRec("Desde un plano", subtitulo = "Foto, captura o PDF del recinto", onAtras = onAtras.takeIf { vm.ocupado == null })
        val p = plano
        if (vm.ocupado != null) {
            LeyendoPlano(vm, p)
            return@Column
        }
        val falla = vm.falla
        Column(
            Modifier.weight(1f).v4Desplazable().padding(horizontal = V4Dim.Pad).padding(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            if (p == null) {
                Text(
                    "Fotografía el plano en papel, elige una imagen o un PDF. La IA lee las zonas y el motor dibuja el mapa con el aforo exacto que le des.",
                    style = V4Letra.Body, color = c.tx2,
                )
                EntradaDeMapa("Tomar foto", "Con la cámara, de frente y con buena luz", Ph.Camera, c.info, c.infoBg, selectores.tomarFoto)
                EntradaDeMapa("Elegir de la galería", "Una foto o una captura del plano", Ph.MapTrifold, c.goldText, if (c.oscuro) V4Oro.C300.copy(alpha = 0.16f) else V4Oro.C100, selectores.galeria)
                EntradaDeMapa("Elegir un PDF o archivo", "El plano que te mandó el recinto", Ph.FileText, c.ok, c.okBg, selectores.archivo)
                if (preparando) Text("Preparando el archivo…", style = V4Letra.Label, color = c.tx2)
            } else {
                TarjetaPlano(p, onQuitar = { plano = null; vm.falla = null }, difuminada = falla != null)
                if (falla != null) {
                    ErrorDeLectura(falla)
                } else {
                    V4CampoForm(
                        valor = aforo, onCambio = { aforo = it.filter { ch -> ch.isDigit() || ch == ',' || ch == ' ' }; errorAforo = null },
                        etiqueta = "¿Cuántos lugares tiene?", error = errorAforo,
                        ayuda = "De ${FormatoEquipo.entero(LimitesAforo.MINIMO)} a ${FormatoEquipo.entero(LimitesAforo.MAXIMO)}. El mapa queda con este aforo exacto.",
                        teclado = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Next),
                    )
                    CampoLargo(
                        valor = notas, onCambio = { notas = it.take(1500) }, etiqueta = "Notas para la IA (opcional)",
                        minAlto = 96.dp, alDictar = dictar,
                    )
                    if (sinDictado) AvisoLinea("Este ${Aparato.nombre} no tiene dictado por voz. Escribe las notas con el teclado.")
                }
            }
            errorArchivo?.let { AvisoLinea(it, peligro = true) }
        }
        if (p != null) {
            V4PieDeCrear {
                if (falla != null) {
                    // La lectura falló: otra foto, o contar cómo es la sala (la ruta sin plano).
                    BotonRec("Elegir otra foto", { plano = null; vm.falla = null }, icono = Ph.Camera)
                    BotonRec("Descríbela con IA", { vm.falla = null; onDescribir() }, estilo = V4EstiloBoton.Suave, icono = Ph.Sparkle)
                } else {
                    BotonRec("Leer el plano", {
                        val n = LimitesAforo.leer(aforo)
                        if (n == null) errorAforo = LimitesAforo.mensaje()
                        else plano?.let { vm.leerPlano(it.urlDeDatos(), n, notas) }
                    }, icono = Ph.Sparkle)
                }
            }
        }
    }
}

/** El error de la lectura (maqueta 129): una tarjeta rosa con lo que pasó y qué probar. Sin señal o sin sesión, dice eso. */
@Composable
private fun ErrorDeLectura(falla: Falla) {
    val c = LocalV4.current
    val propia = falla.tipo == TipoFalla.OTRA
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(V4Dim.RXl)).background(c.badBg).padding(horizontal = 18.dp, vertical = 16.dp),
        horizontalArrangement = Arrangement.spacedBy(14.dp),
        verticalAlignment = Alignment.Top,
    ) {
        V4Icono(V4Gl.WarningCircleFill, c.bad, tam = 24.dp, modifier = Modifier.padding(top = 1.dp))
        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(
                if (propia) "No pudimos leer las zonas del plano. Prueba con una foto más clara o cuéntanos cómo es la sala." else falla.mensaje,
                style = V4Letra.Strong, color = c.bad,
            )
            if (propia && falla.mensaje.isNotBlank()) Text(falla.mensaje, style = V4Letra.Label, color = c.bad)
        }
    }
}

/** «Leyendo el plano» (maqueta 127): el plano con una línea champaña que lo barre, los segundos que van y «Cancelar». */
@Composable
private fun LeyendoPlano(vm: EditorVM, plano: PlanoElegido?) {
    val c = LocalV4.current
    val p = vm.pensando
    Column(
        Modifier.fillMaxSize().v4Desplazable().padding(horizontal = V4Dim.Pad).padding(bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(18.dp),
    ) {
        BoxWithConstraints(
            Modifier.fillMaxWidth().aspectRatio(1.35f).clip(RoundedCornerShape(V4Dim.RXl)).background(c.card).border(1.dp, c.line, RoundedCornerShape(V4Dim.RXl)),
        ) {
            val b = plano?.vistaPrevia
            if (b != null) Image(b.asImageBitmap(), "El plano que se está leyendo", contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
            else Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { V4IconoVector(Ph.FileText, c.tx3, tam = 40.dp) }
            val alto = maxHeight
            val t = rememberInfiniteTransition(label = "barrido")
            val avance by t.animateFloat(0f, 1f, infiniteRepeatable(tween(2200, easing = LinearEasing), RepeatMode.Reverse), label = "avance")
            val oro = if (c.oscuro) V4Oro.C300 else V4Oro.C500
            Box(
                Modifier.fillMaxWidth().height(36.dp).offset(y = (alto - 36.dp) * avance)
                    .background(Brush.verticalGradient(listOf(Color.Transparent, oro.copy(alpha = 0.30f), Color.Transparent))),
            )
            Box(Modifier.fillMaxWidth().height(2.dp).offset(y = (alto - 2.dp) * avance).background(oro))
        }
        Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text("Leyendo el plano", style = V4Letra.Section, color = c.tx, modifier = Modifier.semantics { heading() })
            Text("Tarda unos 30 segundos.", style = V4Letra.Body, color = c.tx2)
        }
        if (p != null) PensandoRec(p.texto, p.desdeMs, alCancelar = vm::cancelarTrabajo)
        val prog = vm.progresoDescarga
        if (prog != null && prog.first > 0) CargandoRec("Recibiendo el mapa nuevo", prog.first, prog.second)
    }
}

@Composable
private fun TarjetaPlano(p: PlanoElegido, onQuitar: () -> Unit, difuminada: Boolean = false) {
    val c = LocalV4.current
    val tipo = if (p.tipo == TipoPlano.PDF) "PDF" else "Imagen"
    TarjetaRec(Modifier.alpha(if (difuminada) 0.6f else 1f)) {
        Row(Modifier.padding(14.dp), horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(width = 96.dp, height = 72.dp).clip(RoundedCornerShape(V4Dim.RSm)).background(c.bg2), contentAlignment = Alignment.Center) {
                val b = p.vistaPrevia
                if (b != null) Image(b.asImageBitmap(), "Vista previa del plano", contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
                else V4IconoVector(Ph.FileText, c.tx3, tam = 28.dp)
            }
            Column(Modifier.weight(1f)) {
                Text(p.nombre, style = V4Letra.Strong, color = c.tx, maxLines = 2, overflow = TextOverflow.Ellipsis)
                Text("$tipo · ${formatoMB(p.peso)}", style = V4Letra.Label, color = c.tx2)
            }
            BotonRec("Quitar", onQuitar, estilo = V4EstiloBoton.Texto, anchoCompleto = false, alto = 44.dp)
        }
    }
}
