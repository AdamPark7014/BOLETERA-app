package mx.boletera.mobile.ui.admin.eventos

import mx.boletera.mobile.ui.comprador.letraGrande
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
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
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
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import mx.boletera.mobile.data.BorradorDeEvento
import mx.boletera.mobile.data.CampoDelBorrador
import mx.boletera.mobile.data.DatoConOrigen
import mx.boletera.mobile.data.FaltaDelBorrador
import mx.boletera.mobile.data.FechaLocal
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.FormatoNumero
import mx.boletera.mobile.data.FuncionDeBorrador
import mx.boletera.mobile.data.LecturaDelPlano
import mx.boletera.mobile.data.MAXIMO_DE_FUNCIONES
import mx.boletera.mobile.data.MAXIMO_DE_ZONAS
import mx.boletera.mobile.data.RecintoOpcion
import mx.boletera.mobile.data.ZonaDeBorrador
import mx.boletera.mobile.data.datoEnDuda
import mx.boletera.mobile.data.etiquetaDeTipoDeFase
import mx.boletera.mobile.data.preciosPorPlano
import mx.boletera.mobile.data.primeraZonaIncompleta
import mx.boletera.mobile.data.repartirAforo
import mx.boletera.mobile.data.textoDeCupoDeZona
import mx.boletera.mobile.data.textoDePrecioDeZona
import mx.boletera.mobile.ui.admin.Carga
import mx.boletera.mobile.ui.admin.EstadoCarga
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.v4.LocalV4
import mx.boletera.mobile.ui.v4.LocalV4Tinte
import mx.boletera.mobile.ui.v4.V4AvisoDeCrear
import mx.boletera.mobile.ui.v4.V4Boton
import mx.boletera.mobile.ui.v4.V4CampoForm
import mx.boletera.mobile.ui.v4.V4Dim
import mx.boletera.mobile.ui.v4.V4EnlaceConGlifo
import mx.boletera.mobile.ui.v4.V4EstiloBoton
import mx.boletera.mobile.ui.v4.V4Gl
import mx.boletera.mobile.ui.v4.V4Icono
import mx.boletera.mobile.ui.v4.V4IconoVector
import mx.boletera.mobile.ui.v4.V4Letra
import mx.boletera.mobile.ui.v4.V4PildoraDeOrigen
import mx.boletera.mobile.ui.v4.V4TarjetaDeFormulario

/**
 * Las tarjetas con las que se revisa o se arma un borrador de evento, en el sistema v4. Las usan la ruta con IA (llegan llenas y se
 * corrigen) y la ruta paso a paso (llegan vacías): cada una edita su parte del [BorradorDeEvento] y dice al lado de cada campo qué
 * falta. Los avisos de la IA y de dónde salió cada dato se enseñan arriba de cada tarjeta, sin esconder nada.
 */

/** El mensaje de una falta de este campo (y de esta zona o función), solo cuando ya se intentó seguir. */
internal fun faltaDe(faltas: List<FaltaDelBorrador>, campo: CampoDelBorrador, mostrar: Boolean, indice: Int? = null): String? =
    if (!mostrar) null else faltas.firstOrNull { it.campo == campo && it.indice == indice }?.mensaje

/** Lo que se dice bajo un campo que la IA dejó en duda (deducido o que no venía): vacío si el dato es firme. */
private fun avisoDeDuda(b: BorradorDeEvento, clave: String, texto: String): String? =
    if (b.origen == "ia" && datoEnDuda(b.evidencia[clave])) texto else null

/** «Del cartel», «De tu texto»…: de dónde sacó la IA un dato, con el color de qué tan seguro está. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun OrigenesDeLaIa(b: BorradorDeEvento, vararg datos: Pair<String, String>) {
    if (b.origen != "ia") return
    val presentes = datos.mapNotNull { (clave, nombre) -> b.evidencia[clave]?.let { nombre to it } }
    if (presentes.isEmpty()) return
    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        presentes.forEach { (nombre, dato) -> OrigenDelDato(nombre, dato) }
    }
}

@Composable
private fun OrigenDelDato(nombre: String, dato: DatoConOrigen) {
    when (dato.origen) {
        "cartel" -> V4PildoraDeOrigen("$nombre · del cartel", enDuda = false)
        "texto" -> V4PildoraDeOrigen("$nombre · de tu texto", enDuda = false)
        "deducido" -> V4PildoraDeOrigen("$nombre · deducido, revísalo", enDuda = true)
        "falta" -> V4PildoraDeOrigen("$nombre · no venía, puse uno", enDuda = true)
        else -> Unit
    }
}

/** Los avisos que dejó la IA al armar el borrador («No venía la hora, puse 20:00»), juntos en una tarjeta ámbar. */
@Composable
internal fun AvisosDeLaIa(avisos: List<String>, modifier: Modifier = Modifier) {
    if (avisos.isEmpty()) return
    V4AvisoDeCrear(avisos, modifier)
}

// ───────────────────────── Datos ─────────────────────────

@Composable
internal fun TarjetaDatosDelBorrador(
    b: BorradorDeEvento,
    onCambio: (BorradorDeEvento) -> Unit,
    faltas: List<FaltaDelBorrador>,
    mostrar: Boolean,
    modifier: Modifier = Modifier,
    /** Falso en el paso a paso: ahí el título ya lo dice la barra de arriba. */
    conTitulo: Boolean = true,
    /** En la revisión con IA los artistas van aquí (maqueta 115); a mano van en la última pantalla. */
    conArtistas: Boolean = false,
) {
    V4TarjetaDeFormulario("Datos del evento".takeIf { conTitulo }, modifier) {
        OrigenesDeLaIa(b, "title" to "Título", "artists" to "Artistas", "minAge" to "Edad")
        V4CampoForm(
            valor = b.titulo,
            onCambio = { onCambio(b.copy(titulo = it)) },
            etiqueta = "Título",
            error = faltaDe(faltas, CampoDelBorrador.TITULO, mostrar),
            aviso = avisoDeDuda(b, "title", "No venía claro, revísalo."),
            teclado = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Next),
        )
        V4ChipsDeCategoria(
            b.categoria,
            { onCambio(b.copy(categoria = it)) },
            derechaDeEtiqueta = if (b.origen == "ia") ({ V4PildoraDeOrigen("deducido, revísalo", enDuda = true) }) else null,
        )
        if (conArtistas) EditorDeArtistas(b, onCambio)
        V4CampoForm(
            valor = b.descripcion,
            onCambio = { onCambio(b.copy(descripcion = it.take(4000))) },
            etiqueta = "Descripción (opcional)",
            lineas = 4,
            lineasMax = 10,
            marcador = "Qué va a pasar y quién se presenta",
            teclado = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
        )
        V4CampoForm(
            valor = b.edadMinima?.toString().orEmpty(),
            onCambio = { texto -> onCambio(b.copy(edadMinima = texto.filter { it.isDigit() }.take(2).toIntOrNull()?.takeIf { it > 0 })) },
            etiqueta = "Edad mínima (opcional)",
            ayuda = "Déjalo vacío si entra todo público.",
            teclado = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Done),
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
    /** Falso en el paso a paso: ahí el título ya lo dice la barra de arriba. */
    conTitulo: Boolean = true,
    /** Las cuatro fechas en dos por renglón (tableta, teléfono acostado) o una sola columna con las horas en pareja. */
    dosPorFila: Boolean = false,
) {
    val lista = (recintos.estado as? EstadoCarga.Listo)?.dato.orEmpty()
    val zona = lista.firstOrNull { it.id == b.recintoId }?.zonaHoraria
    val empieza: @Composable (Modifier) -> Unit = { m ->
        V4CampoDeFecha(
            "Empieza", b.inicio, { onCambio(b.copy(inicio = it)) }, m,
            error = faltaDe(faltas, CampoDelBorrador.INICIO, mostrar),
            aviso = avisoDeDuda(b, "date", "No venía claro, revísala."),
            zonaHoraria = zona,
        )
    }
    val puertas: @Composable (Modifier) -> Unit = { m ->
        V4CampoDeFecha(
            "Abren puertas", b.puertas, { onCambio(b.copy(puertas = it)) }, m,
            marcador = "Sin hora",
            error = faltaDe(faltas, CampoDelBorrador.PUERTAS, mostrar),
            aviso = avisoDeDuda(b, "doors", "No venía, puse esta hora."),
            opcional = true, zonaHoraria = zona, reloj = true,
        )
    }
    val termina: @Composable (Modifier) -> Unit = { m ->
        V4CampoDeFecha(
            "Termina", b.fin, { onCambio(b.copy(fin = it)) }, m,
            marcador = "Sin fin",
            error = faltaDe(faltas, CampoDelBorrador.FIN, mostrar),
            opcional = true, zonaHoraria = zona, reloj = true,
        )
    }
    val venta: @Composable (Modifier) -> Unit = { m ->
        V4CampoDeFecha(
            "Abre la venta", b.abreVenta, { onCambio(b.copy(abreVenta = it)) }, m,
            marcador = "Al publicar",
            error = faltaDe(faltas, CampoDelBorrador.ABRE_VENTA, mostrar),
            opcional = true, zonaHoraria = zona,
        )
    }
    V4TarjetaDeFormulario("Fecha y recinto".takeIf { conTitulo }, modifier, subtitulo = "Las horas son las del recinto.") {
        OrigenesDeLaIa(b, "date" to "Fecha", "doors" to "Puertas", "venue" to "Recinto")
        if (dosPorFila) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.Top) {
                empieza(Modifier.weight(1f)); puertas(Modifier.weight(1f))
            }
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.Top) {
                termina(Modifier.weight(1f)); venta(Modifier.weight(1f))
            }
        } else {
            empieza(Modifier)
            // Con letra grande cada hora va en su renglón: en pareja las etiquetas se parten y los campos quedan desparejos.
            if (letraGrande()) {
                puertas(Modifier); termina(Modifier)
            } else Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.Top) {
                puertas(Modifier.weight(1f)); termina(Modifier.weight(1f))
            }
            venta(Modifier)
        }
        val sinCoincidencia = b.recintoId.isBlank() && b.recintoTexto.isNotBlank()
        V4CampoDeRecinto(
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
    lecturaDelPlano: LecturaDelPlano,
    alReleerPlano: () -> Unit,
    modifier: Modifier = Modifier,
    /** Falso en el paso a paso: ahí el título ya lo dice la barra de arriba. */
    conTitulo: Boolean = true,
) {
    val c = LocalV4.current
    // El recinto tiene plano: sus zonas ya se saben y solo falta el precio de cada una.
    if (b.preciosPorPlano || lecturaDelPlano == LecturaDelPlano.LEYENDO || lecturaDelPlano == LecturaDelPlano.FALLO) {
        TarjetaPreciosDelPlano(b, onCambio, faltas, mostrar, lecturaDelPlano, alReleerPlano, modifier, conTitulo)
        return
    }
    // Cada vez que se quita una zona o se reparte el aforo las filas se arman de nuevo con lo que dice el borrador.
    var version by remember { mutableIntStateOf(0) }
    // Solo una zona abierta a la vez; las demás van recogidas en una fila (nombre, lugares, precio y lápiz).
    var abierta by remember { mutableIntStateOf(primeraZonaIncompleta(b.zonas)) }
    val primeraConFalta = if (!mostrar) null else faltas.firstOrNull { it.campo == CampoDelBorrador.ZONAS && it.indice != null }?.indice
    LaunchedEffect(mostrar, primeraConFalta) { if (primeraConFalta != null) abierta = primeraConFalta }
    val generales = if (!mostrar) null else faltas.firstOrNull { it.campo == CampoDelBorrador.ZONAS && it.indice == null }?.mensaje
    val sinCupo = b.zonas.any { (it.cupo ?: 0) <= 0 }
    V4TarjetaDeFormulario("Zonas y precios".takeIf { conTitulo }, modifier, separacion = 12.dp) {
        OrigenesDeLaIa(b, "zones" to "Zonas")
        b.zonas.forEachIndexed { i, z ->
            key(version, i) {
                if (abierta == i) {
                    ZonaAbierta(
                        posicion = i + 1,
                        zona = z,
                        error = faltaDe(faltas, CampoDelBorrador.ZONAS, mostrar, i),
                        puedeQuitar = b.zonas.size > 1,
                        onCambio = { nueva -> onCambio(b.copy(zonas = b.zonas.toMutableList().also { it[i] = nueva })) },
                        onQuitar = {
                            onCambio(b.copy(zonas = b.zonas.toMutableList().also { it.removeAt(i) }))
                            abierta = -1
                            version++
                        },
                        onListo = { abierta = -1 },
                    )
                } else {
                    ZonaRecogida(
                        posicion = i + 1,
                        zona = z,
                        error = faltaDe(faltas, CampoDelBorrador.ZONAS, mostrar, i),
                        onAbrir = { abierta = i },
                    )
                }
            }
        }
        if (generales != null) Text(generales, color = c.bad, style = V4Letra.LabelStrong)
        val total = b.cupoTotal
        if (total > 0) {
            val destacado = SpanStyle(fontWeight = FontWeight.SemiBold, color = c.tx)
            Text(
                buildAnnotatedString {
                    append("Cupo de todas las zonas: ")
                    withStyle(destacado) { append(FormatoEquipo.entero(total)) }
                    if (aforoDelRecinto > 0) {
                        append(" de ")
                        withStyle(destacado) { append(FormatoEquipo.entero(aforoDelRecinto)) }
                        append(" lugares del recinto.")
                    } else {
                        append(" lugares.")
                    }
                },
                color = c.tx2,
                style = V4Letra.Label,
            )
        }
        if (sinCupo && aforoDelRecinto > 0) {
            V4Boton(
                "Repartir el aforo del recinto",
                { onCambio(b.copy(zonas = repartirAforo(b.zonas, aforoDelRecinto))); abierta = -1; version++ },
                estilo = V4EstiloBoton.Secundario,
                icono = V4Gl.UsersThreeFill,
            )
        }
        if (b.zonas.size < MAXIMO_DE_ZONAS) {
            V4Boton(
                "Agregar zona",
                {
                    onCambio(b.copy(zonas = b.zonas + ZonaDeBorrador("", 0.0, null)))
                    abierta = b.zonas.size
                },
                estilo = V4EstiloBoton.Secundario,
                icono = V4Gl.Plus,
            )
        }
        if (b.notaDePrecios.isNotBlank()) Text(b.notaDePrecios, color = c.tx2, style = V4Letra.Label)
    }
}

/** Una zona recogida: punto del color del evento, nombre y lugares a la izquierda, precio fuerte y lápiz a la derecha. */
@Composable
private fun ZonaRecogida(posicion: Int, zona: ZonaDeBorrador, error: String?, onAbrir: () -> Unit) {
    val c = LocalV4.current
    val tinte = LocalV4Tinte.current
    val forma = RoundedCornerShape(V4Dim.RLg)
    val nombre = zona.nombre.ifBlank { "Zona $posicion" }
    Column {
        Row(
            Modifier
                .fillMaxWidth()
                .heightIn(min = 72.dp)
                .clip(forma)
                .background(c.bg)
                .border(if (error != null) 2.dp else 1.dp, if (error != null) c.bad else c.line2, forma)
                .clickable(role = Role.Button, onClickLabel = "Editar la zona $nombre", onClick = onAbrir)
                .padding(start = 16.dp, end = 6.dp, top = 12.dp, bottom = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(Modifier.size(12.dp).clip(CircleShape).background(tinte.ev))
            Spacer(Modifier.width(14.dp))
            Column(Modifier.weight(1f)) {
                Text(nombre, color = c.tx, style = V4Letra.Strong, maxLines = 2, overflow = TextOverflow.Ellipsis)
                Text(textoDeCupoDeZona(zona.cupo), color = c.tx2, style = V4Letra.Meta)
            }
            Spacer(Modifier.width(8.dp))
            Text(textoDePrecioDeZona(zona.precio), color = c.tx, style = V4Letra.Strong, maxLines = 1)
            Box(Modifier.size(V4Dim.Tap), contentAlignment = Alignment.Center) { V4Icono(V4Gl.Pencil, c.tx2, tam = 20.dp) }
        }
        if (error != null) Text(error, color = c.bad, style = V4Letra.Meta, modifier = Modifier.padding(start = 16.dp, top = 6.dp))
    }
}

/** La zona que se está editando: panel gris con su nombre, precio y cupo; «Listo» la recoge y el bote la quita. */
@Composable
private fun ZonaAbierta(
    posicion: Int,
    zona: ZonaDeBorrador,
    error: String?,
    puedeQuitar: Boolean,
    onCambio: (ZonaDeBorrador) -> Unit,
    onQuitar: () -> Unit,
    onListo: () -> Unit,
) {
    val c = LocalV4.current
    val tinte = LocalV4Tinte.current
    val forma = RoundedCornerShape(V4Dim.RLg)
    var precio by remember { mutableStateOf(if (zona.precio > 0) FormatoNumero.sinCerosDeMas(zona.precio) else "") }
    var cupo by remember { mutableStateOf(zona.cupo?.toString().orEmpty()) }
    // El aviso va debajo del campo del que habla (el servidor y el borrador lo dicen con la palabra «precio» o «cupo»).
    val delPrecio = error?.contains("precio", ignoreCase = true) == true
    val delCupo = error?.contains("cupo", ignoreCase = true) == true && !delPrecio
    val errorPrecio = error.takeIf { delPrecio }
    val errorCupo = error.takeIf { delCupo }
    val errorNombre = error.takeIf { !delPrecio && !delCupo }
    Column(
        Modifier
            .fillMaxWidth()
            .clip(forma)
            .background(c.bg)
            .border(2.dp, tinte.ev, forma)
            .padding(start = 16.dp, end = 16.dp, top = 4.dp, bottom = 14.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Row(Modifier.heightIn(min = V4Dim.Tap), verticalAlignment = Alignment.CenterVertically) {
            Text("Zona $posicion", color = c.tx2, style = V4Letra.LabelStrong, modifier = Modifier.weight(1f))
            if (puedeQuitar) {
                Box(
                    Modifier
                        .size(V4Dim.Tap)
                        .clip(CircleShape)
                        .clickable(role = Role.Button, onClick = onQuitar)
                        .semantics { contentDescription = "Quitar la zona $posicion" },
                    contentAlignment = Alignment.Center,
                ) { V4IconoVector(Ph.Trash, c.bad, tam = 22.dp) }
            }
        }
        V4CampoForm(
            valor = zona.nombre,
            onCambio = { onCambio(zona.copy(nombre = it)) },
            etiqueta = "Nombre (General, VIP, Palco…)",
            error = errorNombre,
            sobreHueco = true,
            teclado = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Next),
        )
        val campoPrecio: @Composable (Modifier) -> Unit = { m ->
            V4CampoForm(
                valor = precio,
                onCambio = { texto ->
                    precio = texto
                    onCambio(zona.copy(precio = FormatoNumero.leer(texto) ?: 0.0))
                },
                etiqueta = "Precio (MXN)",
                modifier = m,
                error = errorPrecio,
                sobreHueco = true,
                teclado = KeyboardOptions(keyboardType = KeyboardType.Decimal, imeAction = ImeAction.Next),
            )
        }
        val campoCupo: @Composable (Modifier) -> Unit = { m ->
            V4CampoForm(
                valor = cupo,
                onCambio = { texto ->
                    val limpio = texto.filter { it.isDigit() }.take(6)
                    cupo = limpio
                    onCambio(zona.copy(cupo = limpio.toIntOrNull()?.takeIf { it > 0 }))
                },
                etiqueta = "Cupo",
                modifier = m,
                error = errorCupo,
                sobreHueco = true,
                teclado = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Done),
            )
        }
        if (letraGrande()) {
            campoPrecio(Modifier); campoCupo(Modifier)
        } else Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.Top) {
            campoPrecio(Modifier.weight(1f)); campoCupo(Modifier.weight(1f))
        }
        V4EnlaceConGlifo("Listo", onListo, glifo = V4Gl.Check)
    }
}

// ───────────────────────── Artistas, funciones y fases ─────────────────────────

/** Los artistas como fichas con su X, y un campo para agregar otro. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun EditorDeArtistas(b: BorradorDeEvento, onCambio: (BorradorDeEvento) -> Unit) {
    val c = LocalV4.current
    var nuevoArtista by remember { mutableStateOf("") }
    val agregarArtista = {
        val limpio = nuevoArtista.trim()
        if (limpio.isNotEmpty() && b.artistas.none { it.equals(limpio, ignoreCase = true) }) onCambio(b.copy(artistas = b.artistas + limpio))
        nuevoArtista = ""
    }
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        if (b.artistas.isNotEmpty()) {
            Text("Artistas", color = c.tx2, style = V4Letra.LabelStrong)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                b.artistas.forEach { a -> V4FichaConQuitar(a, { onCambio(b.copy(artistas = b.artistas - a)) }) }
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.Bottom) {
            V4CampoForm(
                valor = nuevoArtista,
                onCambio = { nuevoArtista = it },
                etiqueta = "Agregar artista",
                modifier = Modifier.weight(1f),
                teclado = KeyboardOptions(capitalization = KeyboardCapitalization.Words, imeAction = ImeAction.Done),
                acciones = KeyboardActions(onDone = { agregarArtista() }),
            )
            V4Boton("Agregar", agregarArtista, estilo = V4EstiloBoton.Secundario, anchoCompleto = false, habilitado = nuevoArtista.isNotBlank())
        }
    }
}

@Composable
internal fun TarjetaExtrasDelBorrador(
    b: BorradorDeEvento,
    onCambio: (BorradorDeEvento) -> Unit,
    faltas: List<FaltaDelBorrador>,
    mostrar: Boolean,
    recintos: Carga<List<RecintoOpcion>>,
    modifier: Modifier = Modifier,
    conArtistas: Boolean = true,
) {
    val c = LocalV4.current
    val lista = (recintos.estado as? EstadoCarga.Listo)?.dato.orEmpty()
    V4TarjetaDeFormulario(
        if (conArtistas) "Artistas y más fechas (opcional)" else "Más fechas (opcional)",
        modifier,
    ) {
        if (conArtistas) EditorDeArtistas(b, onCambio)
        Text("Otras funciones", color = c.tx2, style = V4Letra.LabelStrong)
        if (b.funciones.isEmpty()) {
            Text("El mismo evento en otro día u otra hora.", color = c.tx2, style = V4Letra.Label)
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
            V4Boton(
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
                estilo = V4EstiloBoton.Secundario,
                icono = V4Gl.CalendarPlus,
            )
        }

        if (b.fases.isNotEmpty()) {
            Text("Fases de venta que leyó la IA", color = c.tx2, style = V4Letra.LabelStrong)
            b.fases.forEachIndexed { i, f ->
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text("${f.nombre.ifBlank { "Fase" }} · ${etiquetaDeTipoDeFase(f.tipo)}", color = c.tx, style = V4Letra.Strong, maxLines = 2)
                        val cuando = listOf(f.abre, f.cierra).filter { it.isNotBlank() }.joinToString(" → ") { FechaLocal.etiqueta(it).ifBlank { it } }
                        if (cuando.isNotBlank()) Text(cuando, color = c.tx2, style = V4Letra.Meta)
                    }
                    Box(
                        Modifier
                            .size(V4Dim.Tap)
                            .clip(CircleShape)
                            .clickable(role = Role.Button) { onCambio(b.copy(fases = b.fases.toMutableList().also { it.removeAt(i) })) }
                            .semantics { contentDescription = "Quitar la fase ${f.nombre}" },
                        contentAlignment = Alignment.Center,
                    ) { V4Icono(V4Gl.X, c.tx2, tam = 18.dp) }
                }
            }
            Text("Las fases se crean con el evento; después se ajustan en «Fases de venta».", color = c.tx2, style = V4Letra.Label)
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
    val c = LocalV4.current
    val forma = RoundedCornerShape(V4Dim.RLg)
    val zona = ((recintos.estado as? EstadoCarga.Listo)?.dato.orEmpty()).firstOrNull { it.id == funcion.recintoId }?.zonaHoraria
    Column(
        Modifier
            .fillMaxWidth()
            .clip(forma)
            .background(c.bg)
            .border(1.dp, c.line2, forma)
            .padding(start = 16.dp, end = 16.dp, top = 4.dp, bottom = 16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Función $numero", color = c.tx, style = V4Letra.Strong, modifier = Modifier.weight(1f))
            Box(
                Modifier
                    .size(V4Dim.Tap)
                    .clip(CircleShape)
                    .clickable(role = Role.Button, onClick = onQuitar)
                    .semantics { contentDescription = "Quitar la función $numero" },
                contentAlignment = Alignment.Center,
            ) { V4IconoVector(Ph.Trash, c.bad, tam = 22.dp) }
        }
        V4CampoDeFecha("Empieza", funcion.inicio, { onCambio(funcion.copy(inicio = it)) }, error = error, zonaHoraria = zona, sobreHueco = true)
        V4CampoDeFecha(
            "Abren puertas", funcion.puertas, { onCambio(funcion.copy(puertas = it)) },
            marcador = "Sin hora", opcional = true, zonaHoraria = zona, sobreHueco = true, reloj = true,
        )
        V4CampoDeRecinto(
            recintos = recintos,
            elegidoId = funcion.recintoId,
            onElegir = { r -> onCambio(funcion.copy(recintoId = r.id, recintoTexto = r.nombre, ciudad = r.ciudad)) },
            sobreHueco = true,
        )
    }
}
