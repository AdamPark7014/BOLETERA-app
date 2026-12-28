package mx.boletera.mobile.ui.v4

import mx.boletera.mobile.data.FavoritosDeModulos
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.draw.clip
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.remember
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.getValue
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.clickable
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.ui.comun.inicialesDe

/** Un módulo de «Módulos»: su ícono 3D (`v5_mod_<icono>`), su nombre y, si lo hay, un dato real. */
internal class ModuloDeMas(
    /** El de la tabla única de módulos sin el modo («recintos»): con él se guardan los favoritos. */
    val id: String,
    val icono: String,
    val nombre: String,
    val dato: String? = null,
    val onClick: () -> Unit,
)

/**
 * «Módulos»: buscador, los favoritos que cada quien elige en tarjetas de su color, todos los que su rol puede abrir en cuadrícula y la
 * cuenta. Los ajustes, lo legal y cerrar sesión están en «Tu cuenta»; pasar a otro perfil abre «Elige tu perfil», fuera del admin.
 * Gemela de `V4AdminMas.swift`.
 */
@Composable
internal fun MasV4(
    cuenta: String,
    nombre: String?,
    correo: String?,
    cargo: String,
    organizacion: String?,
    modulos: List<ModuloDeMas>,
    onCambiarDePerfil: (() -> Unit)?,
    /** Folio, nombre o correo directo a la lista de Ventas; `null` si el rol no la ve. */
    onBuscarEnVentas: ((String) -> Unit)?,
    onCuenta: () -> Unit,
) {
    V4Tema(columna = false) {
        val c = LocalV4.current
        val contexto = LocalContext.current
        val pocos = FavoritosDeModulos.sonPocos(modulos.size)
        var guardados by remember(cuenta) { mutableStateOf(FavoritosDeModulos.leer(contexto, cuenta)) }
        var editando by rememberSaveable { mutableStateOf(false) }
        var texto by rememberSaveable { mutableStateOf("") }
        val buscado = texto.trim()
        val idsFavoritos = FavoritosDeModulos.elegidos(guardados, modulos.map { it.id })
        // En el orden en que se eligieron.
        val favoritos = if (pocos) modulos else idsFavoritos.mapNotNull { id -> modulos.firstOrNull { it.id == id } }
        val alTocar: (ModuloDeMas) -> Unit = { m ->
            if (editando && !pocos) {
                val nuevos = FavoritosDeModulos.alternar(m.id, idsFavoritos)
                guardados = nuevos
                FavoritosDeModulos.guardar(contexto, cuenta, nuevos)
            } else {
                m.onClick()
            }
        }
        val ancho = LocalConfiguration.current.screenWidthDp >= 600
        val letraGrande = LocalDensity.current.fontScale > 1.5f

        Column(
            Modifier.fillMaxSize().v4Desplazable().padding(horizontal = V4Dim.Pad).padding(top = 8.dp, bottom = 28.dp),
            verticalArrangement = Arrangement.spacedBy(20.dp),
        ) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Módulos", color = c.tx, style = V4Letra.Title, maxLines = 1, modifier = Modifier.semantics { heading() })
                    val linea = listOfNotNull(cargo.takeIf { it.isNotBlank() }, organizacion?.takeIf { it.isNotBlank() }).joinToString(" · ")
                    if (linea.isNotEmpty()) Text(linea, color = c.tx2, style = V4Letra.Label, maxLines = 2, overflow = TextOverflow.Ellipsis)
                }
                Spacer(Modifier.width(12.dp))
                V4CirculoDeCuenta(
                    inicialesDe(nombre, correo),
                    Modifier.clickable(onClickLabel = "Abrir tu cuenta", role = Role.Button, onClick = onCuenta)
                        .semantics { contentDescription = "Tu cuenta: ${nombre?.takeIf { it.isNotBlank() } ?: correo.orEmpty()}" },
                    tam = 52.dp,
                )
            }
            val encontrados = modulos.filter { FavoritosDeModulos.coincide(it.nombre, buscado) }
            if (!pocos) {
                V4CampoBusqueda(
                    texto, { texto = it }, if (onBuscarEnVentas == null) "Buscar un módulo" else "Módulo, folio o cliente",
                    onBuscar = {
                        if (buscado.isNotEmpty()) encontrados.firstOrNull()?.onClick?.invoke() ?: onBuscarEnVentas?.invoke(buscado)
                    },
                )
            }
            if (buscado.isEmpty() || pocos) {
                Favoritos(favoritos, pocos, editando, { editando = !editando }, alTocar, columnas = if (letraGrande) 1 else if (ancho) 4 else 2)
                if (!pocos) Todos(modulos, idsFavoritos, editando, alTocar, columnas = if (letraGrande) 2 else if (ancho) 7 else 4)
                V4Tarjeta {
                    V4Fila(titulo = "Tu cuenta y ajustes", onClick = onCuenta, fin = { Flecha() })
                    if (onCambiarDePerfil != null) V4Fila(titulo = "Cambiar de perfil", onClick = onCambiarDePerfil, conLinea = true, fin = { Flecha() })
                }
            } else {
                Resultados(encontrados, buscado, onBuscarEnVentas)
            }
        }
    }
}

@Composable
private fun Flecha() = V4Icono(V4Gl.CaretRight, LocalV4.current.tx3, tam = 16.dp)

@Composable
private fun TituloDeGrupo(titulo: String, accion: @Composable () -> Unit = {}) {
    Row(Modifier.fillMaxWidth().heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(titulo, color = LocalV4.current.tx, style = V4Letra.Section, modifier = Modifier.weight(1f).semantics { heading() })
        accion()
    }
}

/** Los elegidos, en grande y cada uno en su color. */
@Composable
private fun Favoritos(
    favoritos: List<ModuloDeMas>, pocos: Boolean, editando: Boolean, onEditar: () -> Unit, onTocar: (ModuloDeMas) -> Unit, columnas: Int,
) {
    val c = LocalV4.current
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        if (!pocos) {
            TituloDeGrupo("Favoritos") {
                Box(
                    Modifier.heightIn(min = 48.dp).widthIn(min = 48.dp).clip(RoundedCornerShape(50))
                        .clickable(onClickLabel = if (editando) "Terminar de elegir favoritos" else "Elegir favoritos", role = Role.Button, onClick = onEditar)
                        .padding(horizontal = 8.dp),
                    contentAlignment = Alignment.CenterEnd,
                ) { Text(if (editando) "Listo" else "Editar", color = c.goldText, style = V4Letra.Strong) }
            }
        }
        if (favoritos.isEmpty()) {
            Text("Toca «Editar» y elige hasta ${FavoritosDeModulos.MAXIMO}.", color = c.tx2, style = V4Letra.Body)
        }
        favoritos.chunked(columnas).forEach { fila ->
            Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                fila.forEach { m ->
                    Box(Modifier.weight(1f).fillMaxHeight()) {
                        V4SobreColor(m.icono) {
                            V4Tarjeta(Modifier.fillMaxWidth().fillMaxHeight(), onClick = { onTocar(m) }, relleno = PaddingValues(16.dp)) {
                                V4IconoModulo(m.icono, tam = 56.dp)
                                Spacer(Modifier.height(12.dp))
                                val s = LocalV4.current
                                Text(m.nombre, color = s.tx, style = V4Letra.FigS.copy(fontSize = 18.sp, lineHeight = 22.sp), maxLines = 2, overflow = TextOverflow.Ellipsis)
                                if (m.dato != null) Text(m.dato, color = s.tx2, style = V4Letra.Meta, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            }
                        }
                        if (editando && !pocos) MarcaDeFavorito(true, Modifier.align(Alignment.TopEnd).padding(12.dp))
                    }
                }
                repeat(columnas - fila.size) { Spacer(Modifier.weight(1f)) }
            }
        }
    }
}

/** Todo lo que este rol puede abrir, en cuadrícula. Al editar, un toque lo pone o lo quita de favoritos. */
@Composable
private fun Todos(modulos: List<ModuloDeMas>, elegidos: List<String>, editando: Boolean, onTocar: (ModuloDeMas) -> Unit, columnas: Int) {
    val c = LocalV4.current
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        TituloDeGrupo("Todos")
        V4Tarjeta(relleno = PaddingValues(horizontal = 10.dp, vertical = 16.dp)) {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                modulos.chunked(columnas).forEach { fila ->
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        fila.forEach { m ->
                            Column(
                                Modifier.weight(1f).clip(RoundedCornerShape(16.dp)).clickable(role = Role.Button) { onTocar(m) }
                                    .semantics(mergeDescendants = true) { if (editando) selected = m.id in elegidos }
                                    .padding(vertical = 6.dp),
                                horizontalAlignment = Alignment.CenterHorizontally,
                            ) {
                                Box {
                                    V4IconoModulo(m.icono, tam = 58.dp)
                                    if (editando) MarcaDeFavorito(m.id in elegidos, Modifier.align(Alignment.TopEnd).offset(x = 8.dp, y = (-6).dp))
                                }
                                Spacer(Modifier.height(8.dp))
                                Text(m.nombre, color = c.tx, style = V4Letra.Meta, textAlign = TextAlign.Center, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            }
                        }
                        repeat(columnas - fila.size) { Spacer(Modifier.weight(1f)) }
                    }
                }
            }
        }
    }
}

/** Palomita dorada en los elegidos, círculo vacío en los demás. */
@Composable
private fun MarcaDeFavorito(elegido: Boolean, modifier: Modifier) {
    val c = LocalV4.current
    Box(
        modifier.size(26.dp).background(if (elegido) V4Oro.C300 else c.card, CircleShape).border(1.5.dp, if (elegido) V4Negro else c.line2, CircleShape),
        contentAlignment = Alignment.Center,
    ) { if (elegido) V4Icono(V4Gl.Check, V4Negro, tam = 13.dp) }
}

@Composable
private fun Resultados(encontrados: List<ModuloDeMas>, buscado: String, onBuscarEnVentas: ((String) -> Unit)?) {
    V4Tarjeta {
        if (encontrados.isEmpty() && onBuscarEnVentas == null) {
            V4Estado(glifo = V4Gl.Lupa, titulo = "Ningún módulo se llama así", detalle = "Prueba con otra palabra.")
        }
        encontrados.forEachIndexed { i, m ->
            V4Fila(titulo = m.nombre, subtitulo = m.dato, modulo = m.icono, onClick = m.onClick, conLinea = i > 0, fin = { Flecha() })
        }
        if (onBuscarEnVentas != null) {
            V4Fila(
                titulo = "Buscar «$buscado» en Ventas", subtitulo = "Folio, nombre o correo", modulo = "ordenes",
                onClick = { onBuscarEnVentas(buscado) }, conLinea = encontrados.isNotEmpty(), fin = { Flecha() },
            )
        }
    }
}

/** Las iniciales de la cuenta, en negro con filo dorado: igual en Módulos y en «Tu cuenta». */
@Composable
internal fun V4CirculoDeCuenta(iniciales: String, modifier: Modifier = Modifier, tam: Dp = 62.dp) {
    // Las iniciales no crecen con la letra del teléfono: el círculo mide lo mismo.
    val letra = (21f * (tam / 62.dp) / LocalDensity.current.fontScale).sp
    Box(
        Modifier.size(tam).clip(CircleShape).then(modifier).background(V4Negro, CircleShape).border(1.5.dp, V4Oro.C500, CircleShape),
        contentAlignment = Alignment.Center,
    ) {
        Text(iniciales, color = V4Oro.C300, style = V4Letra.FigM.copy(fontSize = letra), maxLines = 1, modifier = Modifier.clearAndSetSemantics {})
    }
}
