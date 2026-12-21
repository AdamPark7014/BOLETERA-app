package mx.boletera.mobile.ui.v4

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/*
 * Piezas del diseño v4 que solo usan Taquilla y Promotor (21-12-2026). Las genéricas del sistema siguen en V4Componentes.kt,
 * que no es de este equipo; aquí van las que el comprador no necesita.
 */

/** Una tecla del selector de método: la clave del módulo (efectivo, tarjeta, mixto…) y su nombre. */
class V4TeclaMetodo(val clave: String, val etiqueta: String)

/**
 * Teclas grandes con el ícono del módulo encima y el nombre debajo (Efectivo · Tarjeta · Mixto). La elegida lleva un filo de 2 dp
 * y el nombre en negrita: la forma y el peso la distinguen, no solo el color. Cada tecla ≥ 56 dp de alto y todas del mismo ancho.
 */
@Composable
fun V4TeclasDeMetodo(
    teclas: List<V4TeclaMetodo>,
    elegida: Int,
    onElegir: (Int) -> Unit,
    modifier: Modifier = Modifier,
) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(V4Dim.RMd)
    val filoActivo = if (c.oscuro) c.tx else c.ink
    Row(modifier.fillMaxWidth().selectableGroup(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        teclas.forEachIndexed { i, t ->
            val activa = i == elegida
            Column(
                Modifier
                    .weight(1f)
                    .heightIn(min = 88.dp)
                    .then(if (activa) Modifier.v4Sombra(1, forma) else Modifier)
                    .clip(forma)
                    .background(c.card)
                    .border(if (activa) 2.dp else 1.dp, if (activa) filoActivo else c.line2, forma)
                    .selectable(selected = activa, role = Role.RadioButton, onClick = { onElegir(i) })
                    .padding(horizontal = 6.dp, vertical = 10.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Center,
            ) {
                V4IconoModulo(t.clave, tam = 40.dp)
                Spacer(Modifier.height(6.dp))
                Text(
                    t.etiqueta,
                    color = if (activa) c.tx else c.tx2,
                    style = if (activa) V4Letra.LabelStrong else V4Letra.Label,
                    textAlign = TextAlign.Center,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

/** Círculo con las iniciales de una persona (comprador, cajero). `anillo` dibuja un filo de 2 dp del color dado. */
@Composable
fun V4Avatar(iniciales: String, modifier: Modifier = Modifier, tam: Dp = 44.dp, anillo: Color? = null, relleno: Color = LocalV4.current.bg2) {
    val c = LocalV4.current
    Box(
        modifier
            .size(tam)
            .clip(CircleShape)
            .background(relleno)
            .then(if (anillo != null) Modifier.border(2.dp, anillo, CircleShape) else Modifier.border(1.dp, c.line, CircleShape)),
        contentAlignment = Alignment.Center,
    ) {
        Text(iniciales, color = c.tx, style = V4Letra.FigS.copy(fontSize = (tam.value * 0.34f).sp), maxLines = 1, softWrap = false)
    }
}

/** Un renglón «etiqueta … valor» para tarjetas de cifras (Fondo inicial · $1,000.00): el valor en cifras tabulares, a la derecha. */
@Composable
fun V4FilaDeCifra(
    etiqueta: String,
    valor: String,
    modifier: Modifier = Modifier,
    colorValor: Color = LocalV4.current.tx,
    colorEtiqueta: Color = LocalV4.current.tx2,
    fuerte: Boolean = false,
) {
    Row(modifier.fillMaxWidth().heightIn(min = 40.dp).padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(
            etiqueta,
            color = colorEtiqueta,
            style = if (fuerte) V4Letra.Strong else V4Letra.Body,
            modifier = Modifier.weight(1f),
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
        )
        Spacer(Modifier.width(12.dp))
        Text(
            valor,
            color = colorValor,
            style = (if (fuerte) V4Letra.FigM else V4Letra.Strong).copy(fontFeatureSettings = "tnum"),
            maxLines = 1,
            softWrap = false,
        )
    }
}
