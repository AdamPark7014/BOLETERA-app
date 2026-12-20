package mx.boletera.mobile.ui.admin.eventos

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.data.BorradorDeEvento
import mx.boletera.mobile.data.CampoDelBorrador
import mx.boletera.mobile.data.DatoConOrigen
import mx.boletera.mobile.data.FaltaDelBorrador
import mx.boletera.mobile.data.FechaLocal
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.FormatoNumero
import mx.boletera.mobile.data.FuncionDeBorrador
import mx.boletera.mobile.data.MAXIMO_DE_FUNCIONES
import mx.boletera.mobile.data.MAXIMO_DE_ZONAS
import mx.boletera.mobile.data.RecintoOpcion
import mx.boletera.mobile.data.ZonaDeBorrador
import mx.boletera.mobile.data.etiquetaDeTipoDeFase
import mx.boletera.mobile.data.repartirAforo
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.admin.AvisoAmbar
import mx.boletera.mobile.ui.admin.Carga
import mx.boletera.mobile.ui.admin.Divisor
import mx.boletera.mobile.ui.admin.EstadoCarga
import mx.boletera.mobile.ui.admin.Etiquetita
import mx.boletera.mobile.ui.admin.FilaDeChips
import mx.boletera.mobile.ui.admin.Texto
import mx.boletera.mobile.ui.comun.Alto
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.CampoBT
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.Radio

/**
 * Las tarjetas con las que se revisa o se arma un borrador de evento. Las usan la ruta con IA (llegan llenas y se corrigen)
 * y la ruta paso a paso (llegan vacías): cada una edita su parte del [BorradorDeEvento] y dice al lado de cada campo
 * qué falta. Los avisos de la IA y de dónde salió cada dato se enseñan arriba de cada tarjeta, sin esconder nada.
 */

/** El mensaje de una falta de este campo (y de esta zona o función), solo cuando ya se intentó seguir. */
private fun faltaDe(faltas: List<FaltaDelBorrador>, campo: CampoDelBorrador, mostrar: Boolean, indice: Int? = null): String? =
    if (!mostrar) null else faltas.firstOrNull { it.campo == campo && it.indice == indice }?.mensaje

/** «De tu texto», «Del cartel»…: de dónde sacó la IA un dato, con el color de qué tan seguro está. */
@Composable
private fun OrigenDelDato(nombre: String, dato: DatoConOrigen?) {
    val piel = LocalPiel.current
    if (dato == null) return
    val (texto, color) = when (dato.origen) {
        "cartel" -> "$nombre · del cartel" to piel.exito
        "texto" -> "$nombre · de tu texto" to piel.exito
        "deducido" -> "$nombre · deducido, revísalo" to piel.aviso
        "falta" -> "$nombre · no venía, puse uno" to piel.aviso
        else -> return
    }
    Etiquetita(texto, color)
}

@Composable
private fun OrigenesDeLaIa(b: BorradorDeEvento, vararg datos: Pair<String, String>) {
    if (b.origen != "ia") return
    val presentes = datos.mapNotNull { (clave, nombre) -> b.evidencia[clave]?.let { nombre to it } }
    if (presentes.isEmpty()) return
    FilaDeChips(envolver = true) { presentes.forEach { (nombre, dato) -> OrigenDelDato(nombre, dato) } }
}

/** Los avisos que dejó la IA al armar el borrador («No venía la hora, puse 20:00»). Cada uno en su franja. */
@Composable
internal fun AvisosDeLaIa(avisos: List<String>, modifier: Modifier = Modifier) {
    if (avisos.isEmpty()) return
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Esp.S)) {
        avisos.forEach { AvisoAmbar(it) }
    }
}

// ───────────────────────── Datos ─────────────────────────

@Composable
internal fun TarjetaDatosDelBorrador(
    b: BorradorDeEvento,
    onCambio: (BorradorDeEvento) -> Unit,
    faltas: List<FaltaDelBorrador>,
    mostrar: Boolean,
    modifier: Modifier = Modifier,
) {
    TarjetaDeFormulario("Datos del evento", modifier, subtitulo = "Lo primero que ve la gente.") {
        OrigenesDeLaIa(b, "title" to "Título", "artists" to "Artistas", "minAge" to "Edad")
        CampoBT(
            b.titulo, { onCambio(b.copy(titulo = it)) }, "Título",
            error = faltaDe(faltas, CampoDelBorrador.TITULO, mostrar),
            relleno = false,
        )
        ChipsDeCategoria(b.categoria, { onCambio(b.copy(categoria = it)) })
        CampoDeTextoLargo(
            b.descripcion, { onCambio(b.copy(descripcion = it)) }, "Descripción (opcional)",
            ayuda = "Qué va a pasar, quién se presenta y qué debe saber quien compra.",
            maximoDeLetras = 4000,
        )
        CampoBT(
            b.edadMinima?.toString().orEmpty(),
            { texto -> onCambio(b.copy(edadMinima = texto.filter { it.isDigit() }.take(2).toIntOrNull()?.takeIf { it > 0 })) },
            "Edad mínima (opcional)",
            ayuda = "Déjalo vacío si entra todo público.",
            teclado = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Done),
            relleno = false,
        )
    }
}

// ───────────────────────── Fecha y recinto ─────────────────────────

@Composable
internal fun TarjetaFechaYRecinto(
    b: BorradorDeEvento,
    onCambio: (BorradorDeEvento) -> Unit,
    faltas: List<FaltaDelBorrador>,
    mostrar: Boolean,
    recintos: Carga<List<RecintoOpcion>>,
    onAbrirRecintos: (() -> Unit)?,
    modifier: Modifier = Modifier,
) {
    val lista = (recintos.estado as? EstadoCarga.Listo)?.dato.orEmpty()
    val zona = lista.firstOrNull { it.id == b.recintoId }?.zonaHoraria
    TarjetaDeFormulario("Fecha y recinto", modifier, subtitulo = "Las horas son las del recinto.") {
        OrigenesDeLaIa(b, "date" to "Fecha", "doors" to "Puertas", "venue" to "Recinto")
        CampoDeFecha("Empieza", b.inicio, { onCambio(b.copy(inicio = it)) }, error = faltaDe(faltas, CampoDelBorrador.INICIO, mostrar), zonaHoraria = zona)
        CampoDeFecha("Abren puertas", b.puertas, { onCambio(b.copy(puertas = it)) }, error = faltaDe(faltas, CampoDelBorrador.PUERTAS, mostrar), opcional = true, zonaHoraria = zona)
        CampoDeFecha("Termina", b.fin, { onCambio(b.copy(fin = it)) }, error = faltaDe(faltas, CampoDelBorrador.FIN, mostrar), opcional = true, zonaHoraria = zona)
        CampoDeFecha(
            "Abre la venta", b.abreVenta, { onCambio(b.copy(abreVenta = it)) },
            error = faltaDe(faltas, CampoDelBorrador.ABRE_VENTA, mostrar),
            ayuda = "Vacío = se vende en cuanto publiques.",
            opcional = true, zonaHoraria = zona,
        )
        val sinCoincidencia = b.recintoId.isBlank() && b.recintoTexto.isNotBlank()
        CampoDeRecinto(
            recintos = recintos,
            elegidoId = b.recintoId,
            onElegir = { r -> onCambio(b.copy(recintoId = r.id, recintoTexto = r.nombre, ciudad = r.ciudad)) },
            error = faltaDe(faltas, CampoDelBorrador.RECINTO, mostrar),
            nota = if (sinCoincidencia) "Leí «${b.recintoTexto}», pero no es uno de tus recintos. Elige el que corresponde." else null,
            onAbrirRecintos = onAbrirRecintos,
        )
    }
}

// ───────────────────────── Zonas y precios ─────────────────────────

@Composable
internal fun TarjetaZonasDelBorrador(
    b: BorradorDeEvento,
    onCambio: (BorradorDeEvento) -> Unit,
    faltas: List<FaltaDelBorrador>,
    mostrar: Boolean,
    aforoDelRecinto: Int,
    modifier: Modifier = Modifier,
) {
    val piel = LocalPiel.current
    // Cada vez que se quita una zona o se reparte el aforo las filas se arman de nuevo con lo que dice el borrador.
    var version by remember { mutableIntStateOf(0) }
    val generales = if (!mostrar) null else faltas.firstOrNull { it.campo == CampoDelBorrador.ZONAS && it.indice == null }?.mensaje
    val sinCupo = b.zonas.any { (it.cupo ?: 0) <= 0 }
    TarjetaDeFormulario("Zonas y precios", modifier, subtitulo = "Cada zona es un tipo de boleto con su precio y su cupo.") {
        OrigenesDeLaIa(b, "zones" to "Zonas")
        b.zonas.forEachIndexed { i, z ->
            key(version, i) {
                FilaDeZona(
                    posicion = i + 1,
                    zona = z,
                    error = faltaDe(faltas, CampoDelBorrador.ZONAS, mostrar, i),
                    puedeQuitar = b.zonas.size > 1,
                    onCambio = { nueva -> onCambio(b.copy(zonas = b.zonas.toMutableList().also { it[i] = nueva })) },
                    onQuitar = {
                        onCambio(b.copy(zonas = b.zonas.toMutableList().also { it.removeAt(i) }))
                        version++
                    },
                )
                if (i < b.zonas.lastIndex) Divisor()
            }
        }
        if (generales != null) Texto(generales, tam = 14.sp, color = piel.peligro, peso = FontWeight.SemiBold)
        val total = b.cupoTotal
        if (total > 0) {
            Texto(
                if (aforoDelRecinto > 0) "Cupo de todas las zonas: ${FormatoEquipo.entero(total)} de ${FormatoEquipo.entero(aforoDelRecinto)} lugares del recinto."
                else "Cupo de todas las zonas: ${FormatoEquipo.entero(total)} lugares.",
                tam = 14.sp,
                color = piel.tintaSuave,
            )
        }
        if (sinCupo && aforoDelRecinto > 0) {
            BotonBT(
                "Repartir el aforo del recinto",
                { onCambio(b.copy(zonas = repartirAforo(b.zonas, aforoDelRecinto))); version++ },
                estilo = EstiloBoton.Secundario,
                icono = Ph.ArrowsLeftRight,
            )
        }
        if (b.zonas.size < MAXIMO_DE_ZONAS) {
            BotonBT(
                "Agregar zona",
                { onCambio(b.copy(zonas = b.zonas + ZonaDeBorrador("", 0.0, null))) },
                estilo = EstiloBoton.Secundario,
                icono = Ph.Plus,
            )
        }
        if (b.notaDePrecios.isNotBlank()) Texto(b.notaDePrecios, tam = 14.sp, color = piel.tintaSuave)
    }
}

@Composable
private fun FilaDeZona(
    posicion: Int,
    zona: ZonaDeBorrador,
    error: String?,
    puedeQuitar: Boolean,
    onCambio: (ZonaDeBorrador) -> Unit,
    onQuitar: () -> Unit,
) {
    val piel = LocalPiel.current
    var precio by remember { mutableStateOf(if (zona.precio > 0) FormatoNumero.sinCerosDeMas(zona.precio) else "") }
    var cupo by remember { mutableStateOf(zona.cupo?.toString().orEmpty()) }
    Column(verticalArrangement = Arrangement.spacedBy(Esp.S)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Texto("Zona $posicion", tam = 14.sp, color = piel.tintaSuave, peso = FontWeight.SemiBold, modifier = Modifier.weight(1f))
            if (puedeQuitar) {
                Box(
                    Modifier
                        .size(Alto.Toque)
                        .clickable(role = Role.Button, onClick = onQuitar)
                        .semantics { contentDescription = "Quitar la zona $posicion" },
                    contentAlignment = Alignment.Center,
                ) { Icon(Ph.Trash, contentDescription = null, tint = piel.peligro, modifier = Modifier.size(22.dp)) }
            }
        }
        CampoBT(zona.nombre, { onCambio(zona.copy(nombre = it)) }, "Nombre (General, VIP, Palco…)", error = error, relleno = false)
        Row(horizontalArrangement = Arrangement.spacedBy(Esp.S)) {
            CampoBT(
                precio,
                { texto ->
                    precio = texto
                    onCambio(zona.copy(precio = FormatoNumero.leer(texto) ?: 0.0))
                },
                "Precio (MXN)",
                modifier = Modifier.weight(1f),
                teclado = KeyboardOptions(keyboardType = KeyboardType.Decimal, imeAction = ImeAction.Next),
                relleno = false,
            )
            CampoBT(
                cupo,
                { texto ->
                    val limpio = texto.filter { it.isDigit() }.take(6)
                    cupo = limpio
                    onCambio(zona.copy(cupo = limpio.toIntOrNull()?.takeIf { it > 0 }))
                },
                "Cupo",
                modifier = Modifier.weight(1f),
                teclado = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Done),
                relleno = false,
            )
        }
    }
}

// ───────────────────────── Artistas, funciones y fases ─────────────────────────

@Composable
internal fun TarjetaExtrasDelBorrador(
    b: BorradorDeEvento,
    onCambio: (BorradorDeEvento) -> Unit,
    faltas: List<FaltaDelBorrador>,
    mostrar: Boolean,
    recintos: Carga<List<RecintoOpcion>>,
    modifier: Modifier = Modifier,
) {
    val piel = LocalPiel.current
    var nuevoArtista by remember { mutableStateOf("") }
    val agregarArtista = {
        val limpio = nuevoArtista.trim()
        if (limpio.isNotEmpty() && b.artistas.none { it.equals(limpio, ignoreCase = true) }) onCambio(b.copy(artistas = b.artistas + limpio))
        nuevoArtista = ""
    }
    val lista = (recintos.estado as? EstadoCarga.Listo)?.dato.orEmpty()
    TarjetaDeFormulario("Artistas y más fechas", modifier, subtitulo = "Todo esto es opcional.") {
        Texto("Artistas", tam = 14.sp, color = piel.tintaSuave)
        if (b.artistas.isNotEmpty()) {
            FilaDeChips(envolver = true) {
                b.artistas.forEach { a -> ChipConQuitar(a) { onCambio(b.copy(artistas = b.artistas - a)) } }
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(Esp.S), verticalAlignment = Alignment.Top) {
            CampoBT(
                nuevoArtista, { nuevoArtista = it }, "Agregar artista",
                modifier = Modifier.weight(1f),
                teclado = KeyboardOptions(imeAction = ImeAction.Done),
                acciones = KeyboardActions(onDone = { agregarArtista() }),
                relleno = false,
            )
            BotonBT("Agregar", agregarArtista, Modifier.padding(top = 22.dp), estilo = EstiloBoton.Secundario, anchoCompleto = false, habilitado = nuevoArtista.isNotBlank())
        }

        Divisor()
        Texto("Otras funciones", tam = 14.sp, color = piel.tintaSuave)
        if (b.funciones.isEmpty()) {
            Texto("Si el mismo evento se repite otro día, agrégalo aquí y se crea una función por fecha.", tam = 14.sp, color = piel.tintaSuave)
        }
        b.funciones.forEachIndexed { i, f ->
            key(i, b.funciones.size) {
                FilaDeFuncion(
                    numero = i + 2,
                    funcion = f,
                    error = faltaDe(faltas, CampoDelBorrador.FUNCIONES, mostrar, i),
                    recintos = recintos,
                    onCambio = { nueva -> onCambio(b.copy(funciones = b.funciones.toMutableList().also { it[i] = nueva })) },
                    onQuitar = { onCambio(b.copy(funciones = b.funciones.toMutableList().also { it.removeAt(i) })) },
                )
            }
        }
        if (b.funciones.size < MAXIMO_DE_FUNCIONES) {
            BotonBT(
                "Agregar otra función",
                {
                    val sugerida = FechaLocal.sumarDias(b.funciones.lastOrNull()?.inicio?.takeIf { it.isNotBlank() } ?: b.inicio, 1).orEmpty()
                    val recinto = lista.firstOrNull { it.id == b.recintoId }
                    onCambio(
                        b.copy(
                            funciones = b.funciones + FuncionDeBorrador(sugerida, "", recinto?.nombre ?: b.recintoTexto, recinto?.ciudad ?: b.ciudad, b.recintoId),
                        ),
                    )
                },
                estilo = EstiloBoton.Secundario,
                icono = Ph.CalendarPlus,
            )
        }

        if (b.fases.isNotEmpty()) {
            Divisor()
            Texto("Fases de venta que leyó la IA", tam = 14.sp, color = piel.tintaSuave)
            b.fases.forEachIndexed { i, f ->
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Texto("${f.nombre.ifBlank { "Fase" }} · ${etiquetaDeTipoDeFase(f.tipo)}", peso = FontWeight.SemiBold, maxLineas = 2)
                        val cuando = listOf(f.abre, f.cierra).filter { it.isNotBlank() }.joinToString(" → ") { FechaLocal.etiqueta(it).ifBlank { it } }
                        if (cuando.isNotBlank()) Texto(cuando, tam = 14.sp, color = piel.tintaSuave)
                    }
                    Box(
                        Modifier
                            .size(Alto.Toque)
                            .clickable(role = Role.Button) { onCambio(b.copy(fases = b.fases.toMutableList().also { it.removeAt(i) })) }
                            .semantics { contentDescription = "Quitar la fase ${f.nombre}" },
                        contentAlignment = Alignment.Center,
                    ) { Icon(Ph.X, contentDescription = null, tint = piel.tintaSuave, modifier = Modifier.size(20.dp)) }
                }
            }
            Texto("Las fases se crean con el evento; después se ajustan en «Fases de venta».", tam = 14.sp, color = piel.tintaSuave)
        }
    }
}

@Composable
private fun FilaDeFuncion(
    numero: Int,
    funcion: FuncionDeBorrador,
    error: String?,
    recintos: Carga<List<RecintoOpcion>>,
    onCambio: (FuncionDeBorrador) -> Unit,
    onQuitar: () -> Unit,
) {
    val piel = LocalPiel.current
    val zona = ((recintos.estado as? EstadoCarga.Listo)?.dato.orEmpty()).firstOrNull { it.id == funcion.recintoId }?.zonaHoraria
    Column(
        Modifier
            .fillMaxWidth()
            .background(piel.fondo, RoundedCornerShape(Radio.Campo))
            .border(1.dp, piel.borde, RoundedCornerShape(Radio.Campo))
            .padding(Esp.M),
        verticalArrangement = Arrangement.spacedBy(Esp.M),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Texto("Función $numero", peso = FontWeight.SemiBold, modifier = Modifier.weight(1f))
            Box(
                Modifier
                    .size(Alto.Toque)
                    .clickable(role = Role.Button, onClick = onQuitar)
                    .semantics { contentDescription = "Quitar la función $numero" },
                contentAlignment = Alignment.Center,
            ) { Icon(Ph.Trash, contentDescription = null, tint = piel.peligro, modifier = Modifier.size(22.dp)) }
        }
        CampoDeFecha("Empieza", funcion.inicio, { onCambio(funcion.copy(inicio = it)) }, error = error, zonaHoraria = zona)
        CampoDeFecha("Abren puertas", funcion.puertas, { onCambio(funcion.copy(puertas = it)) }, opcional = true, zonaHoraria = zona)
        CampoDeRecinto(
            recintos = recintos,
            elegidoId = funcion.recintoId,
            onElegir = { r -> onCambio(funcion.copy(recintoId = r.id, recintoTexto = r.nombre, ciudad = r.ciudad)) },
        )
    }
}

/** Un nombre con su X para quitarlo: 48 dp de alto, esquina de chip. */
@Composable
private fun ChipConQuitar(texto: String, onQuitar: () -> Unit) {
    val piel = LocalPiel.current
    val forma = RoundedCornerShape(Radio.Chip)
    Row(
        Modifier
            .heightIn(min = Alto.Toque)
            .clip(forma)
            .background(piel.superficie, forma)
            .border(1.dp, piel.borde, forma)
            .clickable(role = Role.Button, onClick = onQuitar)
            .semantics { contentDescription = "Quitar a $texto" }
            .padding(start = Esp.M, end = Esp.S),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Esp.S),
    ) {
        Texto(texto, tam = 14.sp, peso = FontWeight.SemiBold, maxLineas = 1)
        Icon(Ph.X, contentDescription = null, tint = piel.tintaSuave, modifier = Modifier.size(18.dp))
    }
}
