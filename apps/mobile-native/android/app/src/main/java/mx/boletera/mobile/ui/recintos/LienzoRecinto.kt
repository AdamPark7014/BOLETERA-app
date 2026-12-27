package mx.boletera.mobile.ui.recintos

import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.clickable
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.data.LimitesMapa
import mx.boletera.mobile.data.MapaRecinto
import mx.boletera.mobile.data.SeccionMapa
import mx.boletera.mobile.data.TipoEscenario
import mx.boletera.mobile.data.areaConSigno
import mx.boletera.mobile.ui.v4.LocalV4
import mx.boletera.mobile.ui.v4.V4Oro
import mx.boletera.mobile.ui.v4.v4Sombra
import androidx.compose.foundation.border
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.Tipo
import mx.boletera.mobile.ui.mapa.Camara
import mx.boletera.mobile.ui.mapa.ReglasCamara
import mx.boletera.mobile.ui.mapa.distanciaAPoligono
import mx.boletera.mobile.ui.mapa.encuadre
import mx.boletera.mobile.ui.mapa.escalaMaxima
import mx.boletera.mobile.ui.mapa.limitar
import mx.boletera.mobile.ui.mapa.moverPantalla
import mx.boletera.mobile.ui.mapa.mundoAPantallaX
import mx.boletera.mobile.ui.mapa.mundoAPantallaY
import mx.boletera.mobile.ui.mapa.pantallaAMundoX
import mx.boletera.mobile.ui.mapa.pantallaAMundoY
import mx.boletera.mobile.ui.mapa.radioDeToqueAsiento
import mx.boletera.mobile.ui.mapa.rectVisible
import mx.boletera.mobile.ui.mapa.seCruzan
import mx.boletera.mobile.ui.mapa.zoomAlrededor
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min

/*
 * El mapa del recinto para quien lo administra (no el del comprador: aquí no hay precios ni ofertas).
 * Reusa del mapa del comprador SOLO lo público: el lector del mapa (`parseMapaRecinto`), las matemáticas de la cámara
 * (`ui/mapa/Camara.kt`) y los cálculos de toque (`puntoEnPoligono`, `distanciaAPoligono`). La pintura es propia porque
 * aquí cada zona lleva SU color (el que el administrador le puso) y no la rampa de precio.
 */

/** El mapa listo para pintar: el dibujo, el color de cada zona (por id) y su nombre. */
class VistaMapa(val mapa: MapaRecinto, val colores: Map<String, Color>, val nombres: Map<String, String>) {
    /** Orden de las zonas por área (más chica primero) para que un toque en una zona dentro de otra elija la de adentro. */
    val porArea: List<SeccionMapa> = mapa.secciones.sortedBy { kotlin.math.abs(areaConSigno(it.poligono)) }
}

/** El color de una zona cuyo hex no se entiende: un gris neutro (nunca un color inventado). */
val ZONA_SIN_COLOR: Color = Color.Gray

/** `#rrggbb` → color. Un valor que no se entiende cae a gris, nunca rompe el dibujo. */
fun colorDeHex(hex: String?, respaldo: Color): Color {
    val limpio = hex?.trim()?.removePrefix("#") ?: return respaldo
    if (limpio.length != 6) return respaldo
    val rgb = limpio.toIntOrNull(16) ?: return respaldo
    val r = (rgb shr 16) and 0xFF
    val g = (rgb shr 8) and 0xFF
    val b = rgb and 0xFF
    return Color(r, g, b)
}

private const val NO_HAY = -1

/**
 * @param zonaElegida id de la zona resaltada.
 * @param modoButacas true: tocar elige butacas (bloquear lugares); false: tocar elige una zona.
 * @param butacasMarcadas butacas elegidas ahora; @param butacasBloqueadas las que ya están bloqueadas en el evento.
 * @param reencuadre cambia cuando hay un mapa nuevo (cargado, plantilla, propuesta): la cámara vuelve a «ver todo».
 */
@Composable
fun LienzoRecinto(
    vista: VistaMapa,
    modifier: Modifier = Modifier,
    zonaElegida: String? = null,
    modoButacas: Boolean = false,
    butacasMarcadas: Set<String> = emptySet(),
    butacasBloqueadas: Set<String> = emptySet(),
    reencuadre: Int = 0,
    controles: Boolean = true,
    /** Falso: solo se mira (la ficha del recinto); los toques y gestos los atiende quien lo contiene. */
    interactivo: Boolean = true,
    fondo: Color? = null,
    /** Espacio que el mapa deja libre arriba, abajo y a la derecha (etiquetas, leyenda y controles flotantes): no tapan zonas. */
    reservaArriba: Dp = 0.dp,
    reservaAbajo: Dp = 0.dp,
    reservaDerecha: Dp = 0.dp,
    onZona: (String?) -> Unit = {},
    onButaca: (zonaId: String, butacaId: String, etiqueta: String) -> Unit = { _, _, _ -> },
    onAcercarParaElegir: () -> Unit = {},
) {
    val c4 = LocalV4.current
    val densidad = LocalDensity.current
    val d = densidad.density
    val medidor = rememberTextMeasurer()
    val mapa = vista.mapa
    var camaraPropia by remember(reencuadre) { mutableStateOf<Camara?>(null) }

    BoxWithConstraints(
        modifier
            .clip(RoundedCornerShape(0.dp))
            .background(fondo ?: c4.card),
    ) {
        val ancho = with(densidad) { maxWidth.toPx() }
        val alto = with(densidad) { maxHeight.toPx() }
        if (ancho <= 0f || alto <= 0f) return@BoxWithConstraints

        // Los límites con los que se encuadra: el mapa, corridos para que quede en el hueco que dejan las reservas.
        val limites = remember(mapa.limites, ancho, alto, reservaArriba, reservaAbajo, reservaDerecha, d) {
            val arriba = min(reservaArriba.value * d, alto * 0.3f)
            val abajo = min(reservaAbajo.value * d, alto * 0.3f)
            val derecha = min(reservaDerecha.value * d, ancho * 0.3f)
            val base = mapa.limites
            if (arriba + abajo + derecha <= 0f) {
                base
            } else {
                val w = max(base.ancho, 1f)
                val h = max(base.alto, 1f)
                val s = min((ancho - derecha) * ReglasCamara.OCUPACION / w, (alto - arriba - abajo) * ReglasCamara.OCUPACION / h)
                val w2 = w * ancho / (ancho - derecha)
                val h2 = h * alto / (alto - arriba - abajo)
                val cx2 = base.cx + derecha / (2f * s)
                val cy2 = base.cy - (arriba - abajo) / (2f * s)
                LimitesMapa(cx2 - w2 / 2f, cy2 - h2 / 2f, cx2 + w2 / 2f, cy2 + h2 / 2f)
            }
        }
        val enc = remember(limites, ancho, alto) { encuadre(limites, ancho, alto) }
        val escalaMin = enc.escala
        val escalaMax = remember(enc, mapa.pasoAsiento, d, mapa.tieneAsientos) { escalaMaxima(enc, mapa.pasoAsiento, d, mapa.tieneAsientos) }
        val margenPx = ReglasCamara.MARGEN_DP * d
        val camara = camaraPropia?.let { limitar(it, limites, ancho, alto, escalaMin, escalaMax, margenPx) } ?: enc

        fun poner(c: Camara) { camaraPropia = limitar(c, limites, ancho, alto, escalaMin, escalaMax, margenPx) }

        val resumen = remember(vista) {
            "Mapa del recinto con ${mapa.secciones.size} ${if (mapa.secciones.size == 1) "zona" else "zonas"} y ${mapa.totalAsientos} butacas dibujadas."
        }
        val pasoPx = mapa.pasoAsiento * camara.escala
        val verButacas = pasoPx >= ReglasCamara.ASIENTO_VISIBLE_DP * d

        Canvas(
            Modifier
                .fillMaxSize()
                .semantics { contentDescription = resumen }
                .pointerInput(vista, modoButacas, escalaMin, escalaMax, interactivo) {
                    if (!interactivo) return@pointerInput
                    detectTapGestures(
                        onDoubleTap = { p ->
                            val actual = camaraPropia ?: enc
                            val destino = if (actual.escala < escalaMin * 1.6f) escalaMin * 2.4f else escalaMin
                            val factor = destino / actual.escala
                            poner(zoomAlrededor(actual, factor, p.x, p.y, ancho, alto, escalaMin, escalaMax))
                        },
                        onTap = { p ->
                            val actual = camaraPropia ?: enc
                            val wx = pantallaAMundoX(actual, p.x, ancho)
                            val wy = pantallaAMundoY(actual, p.y, alto)
                            if (modoButacas) {
                                val paso = mapa.pasoAsiento * actual.escala
                                if (paso < ReglasCamara.ASIENTO_TOCABLE_DP * d) {
                                    // Muy lejos para atinarle a una butaca: se acerca al punto tocado.
                                    onAcercarParaElegir()
                                    val factor = (ReglasCamara.ASIENTO_COMODO_DP * d / mapa.pasoAsiento) / actual.escala
                                    poner(zoomAlrededor(actual, factor, p.x, p.y, ancho, alto, escalaMin, escalaMax))
                                } else {
                                    val tocada = butacaCercana(mapa, wx, wy, radioDeToqueAsiento(paso, d) / actual.escala)
                                    if (tocada != null) onButaca(tocada.zonaId, tocada.id, tocada.etiqueta)
                                }
                            } else {
                                onZona(zonaEn(vista, wx, wy, 24f * d / actual.escala))
                            }
                        },
                    )
                }
                .pointerInput(vista, escalaMin, escalaMax, interactivo) {
                    if (!interactivo) return@pointerInput
                    detectTransformGestures { centro, pan, zoom, _ ->
                        val actual = camaraPropia ?: enc
                        val movida = moverPantalla(actual, pan.x, pan.y)
                        poner(zoomAlrededor(movida, zoom, centro.x, centro.y, ancho, alto, escalaMin, escalaMax))
                    }
                },
        ) {
            pintar(
                vista = vista, c = camara, ancho = ancho, alto = alto, d = d, verButacas = verButacas,
                zonaElegida = zonaElegida, marcadas = butacasMarcadas, bloqueadas = butacasBloqueadas,
                tinta = c4.tx, acento = if (c4.oscuro) V4Oro.C300 else V4Oro.C500, escenarioRelleno = c4.bg2, escenarioBorde = c4.line2,
                peligro = c4.bad, fondo = c4.card,
            )
            // Rótulos: el nombre de cada zona en una etiqueta sobre su borde de arriba (fuera de las butacas, donde se lee), y el escenario.
            // Con tope: a 2.0 las etiquetas tapaban las zonas que nombran y salían cortadas.
            val letraDelPlano = minOf(fontScale, 1.3f) / fontScale
            val estiloZona = Tipo.Etiqueta.copy(fontSize = (11f * letraDelPlano).sp, lineHeight = (14f * letraDelPlano).sp)
            // Solo cuando el plano se toca o se mira grande: en la miniatura de la ficha los nombres taparían el dibujo.
            // La elegida primero (siempre se ve) y luego de arriba abajo: la que choca con otra etiqueta ya puesta se omite (la leyenda la nombra).
            val ocupadas = ArrayList<FloatArray>()
            val ordenadas = if (interactivo) mapa.secciones.sortedWith(compareBy({ if (it.id == zonaElegida) 0 else 1 }, { it.limites.minY })) else emptyList()
            for (s in ordenadas) {
                val nombre = vista.nombres[s.id] ?: continue
                val w = s.limites.ancho * camara.escala
                if (w < 40f * d) continue
                val color = vista.colores[s.id] ?: Color.Gray
                val elegida = s.id == zonaElegida
                val tinta = if (elegida) c4.onInk else c4.tx
                val r = medidor.measure(
                    nombre, estiloZona.copy(color = tinta), overflow = TextOverflow.Ellipsis, softWrap = false, maxLines = 1,
                    constraints = Constraints(maxWidth = max(w, 96f * d).toInt().coerceAtLeast(1)),
                )
                val padX = 8f * d
                val padY = 2.5f * d
                val punto = 4f * d
                val anchoEt = r.size.width + padX * 2 + punto * 2 + 5f * d
                val altoEt = r.size.height + padY * 2
                val x = mundoAPantallaX(camara, s.cx, ancho)
                val yBorde = mundoAPantallaY(camara, s.limites.minY, alto)
                val izq = (x - anchoEt / 2f).coerceIn(3f * d, max(3f * d, ancho - anchoEt - 3f * d))
                var arriba = (yBorde - altoEt - 3f * d).coerceAtLeast(3f * d)
                // Si ahí está el escenario, la etiqueta baja al borde de la zona en vez de taparle el rótulo.
                mapa.escenario?.let { e ->
                    val ex = mundoAPantallaX(camara, e.x, ancho)
                    val ey = mundoAPantallaY(camara, e.y, alto)
                    val choca = izq < ex + e.ancho * camara.escala && izq + anchoEt > ex &&
                        arriba < ey + e.fondo * camara.escala && arriba + altoEt > ey
                    if (choca) arriba = yBorde + 3f * d
                }
                val margen = 2f * d
                val choca = ocupadas.any { o -> izq < o[2] + margen && izq + anchoEt > o[0] - margen && arriba < o[3] + margen && arriba + altoEt > o[1] - margen }
                if (choca && !elegida) continue
                ocupadas.add(floatArrayOf(izq, arriba, izq + anchoEt, arriba + altoEt))
                val forma = CornerRadius(altoEt / 2f)
                drawRoundRect(if (elegida) c4.ink else c4.card.copy(alpha = 0.95f), Offset(izq, arriba), Size(anchoEt, altoEt), forma)
                drawRoundRect(color.copy(alpha = 0.9f), Offset(izq, arriba), Size(anchoEt, altoEt), forma, style = Stroke(1.2f * d))
                drawCircle(color, punto, Offset(izq + padX + punto, arriba + altoEt / 2f))
                drawText(r, topLeft = Offset(izq + padX + punto * 2 + 5f * d, arriba + padY))
            }
            mapa.escenario?.let { e ->
                val x = mundoAPantallaX(camara, e.cx, ancho)
                val y = mundoAPantallaY(camara, e.cy, alto)
                val texto = if (e.tipo == TipoEscenario.CANCHA) "CANCHA" else "ESCENARIO"
                val r = medidor.measure(texto, Tipo.Etiqueta.copy(color = c4.tx3), softWrap = false, maxLines = 1)
                if (e.ancho * camara.escala > r.size.width + 8f * d) drawText(r, topLeft = Offset(x - r.size.width / 2f, y - r.size.height / 2f))
            }
        }

        if (controles) {
            val formaControles = RoundedCornerShape(20.dp)
            Column(
                Modifier
                    .align(Alignment.TopEnd)
                    .padding(12.dp)
                    .v4Sombra(2, formaControles)
                    .clip(formaControles)
                    .background(c4.card)
                    .border(1.dp, c4.line, formaControles),
            ) {
                BotonLienzo(Ph.Plus, "Acercar") {
                    val a = camaraPropia ?: enc
                    poner(zoomAlrededor(a, 1.6f, ancho / 2f, alto / 2f, ancho, alto, escalaMin, escalaMax))
                }
                BotonLienzo(Ph.Minus, "Alejar") {
                    val a = camaraPropia ?: enc
                    poner(zoomAlrededor(a, 1f / 1.6f, ancho / 2f, alto / 2f, ancho, alto, escalaMin, escalaMax))
                }
                BotonLienzo(Ph.ArrowsOut, "Ver todo el mapa") { camaraPropia = null }
            }
        }
    }
}

@Composable
private fun BotonLienzo(icono: androidx.compose.ui.graphics.vector.ImageVector, descripcion: String, onClick: () -> Unit) {
    val c4 = LocalV4.current
    Box(
        Modifier
            .size(48.dp)
            .clickable(onClickLabel = descripcion) { onClick() }
            .semantics { role = Role.Button; contentDescription = descripcion },
        contentAlignment = Alignment.Center,
    ) { Icon(icono, contentDescription = null, tint = c4.tx, modifier = Modifier.size(22.dp)) }
}

/* ── ¿Qué se tocó? ── */

private class ButacaTocada(val zonaId: String, val id: String, val etiqueta: String)

/** La butaca más cercana al punto (en unidades del mapa), dentro de `radio`. Solo mira zonas cuyo rectángulo toca el punto. */
private fun butacaCercana(mapa: MapaRecinto, wx: Float, wy: Float, radio: Float): ButacaTocada? {
    var mejor: ButacaTocada? = null
    var mejorD = Float.MAX_VALUE
    for (s in mapa.secciones) {
        val a = s.asientos ?: continue
        val l = s.limites
        if (wx < l.minX - radio || wx > l.maxX + radio || wy < l.minY - radio || wy > l.maxY + radio) continue
        for (i in 0 until a.cantidad) {
            val dx = a.xs[i] - wx
            if (dx > radio || dx < -radio) continue
            val dy = a.ys[i] - wy
            if (dy > radio || dy < -radio) continue
            val dist = hypot(dx, dy)
            if (dist <= radio && dist < mejorD) {
                mejorD = dist
                mejor = ButacaTocada(s.id, a.ids[i], a.descripcion(i))
            }
        }
    }
    return mejor
}

/** La zona tocada: gana la que tiene el dedo adentro (la más chica si hay varias) y, si no, la más cercana dentro del radio. */
internal fun zonaEn(vista: VistaMapa, wx: Float, wy: Float, radio: Float): String? {
    var mejor: SeccionMapa? = null
    var mejorD = Float.MAX_VALUE
    for (s in vista.porArea) {
        val l = s.limites
        if (wx < l.minX - radio || wx > l.maxX + radio || wy < l.minY - radio || wy > l.maxY + radio) continue
        val dist = distanciaAPoligono(wx, wy, s.poligono)
        if (dist > radio) continue
        if (mejor == null || dist < mejorD) { mejor = s; mejorD = dist }
        if (dist == 0f) break
    }
    return mejor?.id
}

/* ── Pintura ── */

private fun DrawScope.pintar(
    vista: VistaMapa, c: Camara, ancho: Float, alto: Float, d: Float, verButacas: Boolean,
    zonaElegida: String?, marcadas: Set<String>, bloqueadas: Set<String>,
    tinta: Color, acento: Color, escenarioRelleno: Color, escenarioBorde: Color, peligro: Color, fondo: Color,
) {
    val mapa = vista.mapa
    val visible: LimitesMapa = rectVisible(c, ancho, alto)

    mapa.escenario?.let { e ->
        val x = mundoAPantallaX(c, e.x, ancho)
        val y = mundoAPantallaY(c, e.y, alto)
        val w = e.ancho * c.escala
        val h = e.fondo * c.escala
        val radio = CornerRadius(min(w, h) * 0.12f)
        drawRoundRect(escenarioRelleno, Offset(x, y), Size(w, h), radio)
        drawRoundRect(escenarioBorde, Offset(x, y), Size(w, h), radio, style = Stroke(1.5f * d))
    }

    for (s in mapa.secciones) {
        if (!seCruzan(s.limites, visible)) continue
        val color = vista.colores[s.id] ?: Color.Gray
        val elegida = s.id == zonaElegida
        val p = s.poligono
        if (p.size < 6) continue
        val ruta = Path().apply {
            moveTo(mundoAPantallaX(c, p[0], ancho), mundoAPantallaY(c, p[1], alto))
            var i = 2
            while (i < p.size) { lineTo(mundoAPantallaX(c, p[i], ancho), mundoAPantallaY(c, p[i + 1], alto)); i += 2 }
            close()
        }
        // Con una zona elegida las demás se apagan (maquetas 131 y 138) para que se vea cuál se está tocando.
        val apagada = zonaElegida != null && !elegida
        drawPath(ruta, color.copy(alpha = if (elegida) 0.55f else if (apagada) 0.10f else 0.30f))
        drawPath(ruta, if (elegida) tinta else color.copy(alpha = if (apagada) 0.35f else 0.9f), style = Stroke(if (elegida) 3f * d else 1.5f * d))
    }

    if (!verButacas) return
    val paso = mapa.pasoAsiento * c.escala
    val radio = min(paso * 0.36f, 9f * d)
    for (s in mapa.secciones) {
        val a = s.asientos ?: continue
        if (!seCruzan(s.limites, visible)) continue
        val color = vista.colores[s.id] ?: Color.Gray
        val apagadaLaZona = zonaElegida != null && s.id != zonaElegida
        for (i in 0 until a.cantidad) {
            val x = mundoAPantallaX(c, a.xs[i], ancho)
            if (x < -radio || x > ancho + radio) continue
            val y = mundoAPantallaY(c, a.ys[i], alto)
            if (y < -radio || y > alto + radio) continue
            val id = a.ids[i]
            when {
                id in marcadas -> {
                    drawCircle(tinta, radio * 1.15f, Offset(x, y))
                    drawCircle(acento, radio * 1.15f, Offset(x, y), style = Stroke(2f * d))
                }
                id in bloqueadas -> {
                    drawCircle(fondo, radio, Offset(x, y))
                    drawCircle(peligro, radio, Offset(x, y), style = Stroke(2f * d))
                    drawLine(peligro, Offset(x - radio * 0.6f, y - radio * 0.6f), Offset(x + radio * 0.6f, y + radio * 0.6f), strokeWidth = 1.6f * d)
                }
                else -> drawCircle(if (apagadaLaZona) color.copy(alpha = 0.28f) else color, radio, Offset(x, y))
            }
        }
    }
}
