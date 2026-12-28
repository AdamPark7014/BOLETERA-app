package mx.boletera.mobile.ui

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.R
import mx.boletera.mobile.data.Perfil
import mx.boletera.mobile.ui.v4.LocalV4
import mx.boletera.mobile.ui.v4.V4BarrasDelSistema
import mx.boletera.mobile.ui.v4.V4BotonIcono
import mx.boletera.mobile.ui.v4.V4Dim
import mx.boletera.mobile.ui.v4.V4Gl
import mx.boletera.mobile.ui.v4.V4Icono
import mx.boletera.mobile.ui.v4.V4IconoModulo
import mx.boletera.mobile.ui.v4.V4Letra
import mx.boletera.mobile.ui.v4.V4Negro
import mx.boletera.mobile.ui.v4.V4Oro
import mx.boletera.mobile.ui.v4.V4Paleta
import mx.boletera.mobile.ui.v4.V4SobreColor
import mx.boletera.mobile.ui.v4.V4Tarjeta

/** Abre «Elige tu perfil». Lo pone la raíz de la app; las pantallas de cuenta solo lo llaman. */
val LocalElegirPerfil = staticCompositionLocalOf<() -> Unit> { {} }

/** El ícono 3D y el color de cada perfil. */
private fun moduloDe(p: Perfil): String = when (p) {
    Perfil.COMPRADOR -> "boletos"
    Perfil.ADMIN -> "reportes"
    Perfil.PROMOTOR -> "promotor"
    Perfil.TAQUILLA -> "taquilla"
    Perfil.PUERTA -> "puerta"
}

private fun tituloDe(p: Perfil): String = if (p == Perfil.ADMIN) "Administración" else p.etiqueta

/**
 * «Elige tu perfil»: la pantalla que separa los perfiles. Está fuera de todos ellos: se ve al entrar (si la cuenta administra y además
 * vende o escanea) y desde «Cambiar de perfil». Gemela de `ElegirPerfilView.swift`.
 */
@Composable
fun ElegirPerfilPantalla(
    disponibles: List<Perfil>,
    /** El perfil abierto, si se llegó desde adentro. */
    actual: Perfil?,
    onCerrar: (() -> Unit)?,
    onElegir: (Perfil) -> Unit,
) {
    CompositionLocalProvider(LocalV4 provides V4Paleta.Noche) {
        V4BarrasDelSistema(oscuro = true)
        BoxWithConstraints(
            Modifier
                .fillMaxSize()
                .background(V4Negro)
                .background(Brush.verticalGradient(0f to V4Oro.C600.copy(alpha = 0.40f), 0.45f to Color.Transparent))
                .systemBarsPadding(),
        ) {
            val dosColumnas = maxWidth >= 600.dp && LocalDensity.current.fontScale <= 1.5f
            val alto = maxHeight
            Column(
                Modifier.fillMaxSize().verticalScroll(rememberScrollState()),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Column(
                    Modifier
                        .widthIn(max = 760.dp)
                        .fillMaxWidth()
                        .heightIn(min = alto)
                        .padding(horizontal = V4Dim.Pad, vertical = 24.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp, Alignment.CenterVertically),
                ) {
                    Image(painterResource(R.mipmap.ic_launcher_foreground), contentDescription = null, modifier = Modifier.size(104.dp).offset(x = (-16).dp))
                    Text(
                        "Elige tu perfil", color = LocalV4.current.tx, style = V4Letra.Title,
                        modifier = Modifier.padding(bottom = 12.dp).semantics { heading() },
                    )
                    disponibles.chunked(if (dosColumnas) 2 else 1).forEach { fila ->
                        Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            fila.forEach { p -> TarjetaDePerfil(p, p == actual, { onElegir(p) }, Modifier.weight(1f).fillMaxHeight()) }
                            if (dosColumnas && fila.size == 1) Spacer(Modifier.weight(1f))
                        }
                    }
                }
            }
            if (onCerrar != null) {
                Box(Modifier.align(Alignment.TopEnd).padding(top = 8.dp, end = 12.dp)) { V4BotonIcono(V4Gl.X, "Cerrar", onCerrar) }
            }
        }
    }
}

@Composable
private fun TarjetaDePerfil(p: Perfil, esActual: Boolean, onClick: () -> Unit, modifier: Modifier) {
    V4SobreColor(moduloDe(p)) {
        val c = LocalV4.current
        V4Tarjeta(
            modifier.semantics { selected = esActual }, radio = V4Dim.RXl, onClick = onClick,
            etiquetaDeToque = "Entrar a ${tituloDe(p)}", relleno = PaddingValues(16.dp),
        ) {
            Row(Modifier.fillMaxWidth().heightIn(min = 84.dp), verticalAlignment = Alignment.CenterVertically) {
                V4IconoModulo(moduloDe(p), tam = 72.dp)
                Spacer(Modifier.width(16.dp))
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(tituloDe(p), color = c.tx, style = V4Letra.FigM.copy(fontSize = 22.sp, lineHeight = 26.sp), maxLines = 2, overflow = TextOverflow.Ellipsis)
                    Text(descripcionDePerfil(p), color = c.tx2, style = V4Letra.Label, maxLines = 3, overflow = TextOverflow.Ellipsis)
                }
                Spacer(Modifier.width(8.dp))
                V4Icono(if (esActual) V4Gl.Check else V4Gl.CaretRight, c.tx, tam = 20.dp)
            }
        }
    }
}
