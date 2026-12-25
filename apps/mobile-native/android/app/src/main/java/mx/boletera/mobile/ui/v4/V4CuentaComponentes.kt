package mx.boletera.mobile.ui.v4

import androidx.annotation.DrawableRes
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.SheetValue
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import java.util.Locale
import mx.boletera.mobile.ui.comun.BarrasDeLaVentanaDeHoja

/* Piezas que comparten «Guardados», «Mis compras» y «Datos y seguridad» (láminas 147 a 152). */

/** «EN CURSO», «HISTORIAL», «TUS DATOS», «SEGURIDAD»: el rótulo espaciado de las láminas. El lector de pantalla lo oye en minúsculas. */
@Composable
internal fun V4RotuloDeSeccion(texto: String, modifier: Modifier = Modifier) {
    Text(
        texto.uppercase(Locale.forLanguageTag("es-MX")),
        color = LocalV4.current.tx3,
        style = V4Letra.MetaStrong.copy(letterSpacing = 0.09.em),
        modifier = modifier.semantics {
            heading()
            contentDescription = texto
        },
    )
}

/** Etiqueta corta de color (estado de una compra, «Desde $812.00»). Sin tope de renglones: con letra grande baja, no se corta. */
@Composable
internal fun V4Etiqueta(texto: String, fondo: Color, letra: Color, modifier: Modifier = Modifier, radio: Dp = 10.dp) {
    Text(
        texto,
        color = letra,
        style = V4Letra.MetaStrong,
        modifier = modifier.clip(RoundedCornerShape(radio)).background(fondo).padding(horizontal = 10.dp, vertical = 4.dp),
    )
}

/** El botón gris con letra negra de las láminas («Dar mi cuenta», «Pedir factura»): la segunda acción, debajo de la principal. */
@Composable
internal fun V4BotonGris(
    texto: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    @DrawableRes icono: Int? = null,
    cargando: Boolean = false,
    alto: Dp = V4Dim.Boton,
) {
    val c = LocalV4.current
    Row(
        modifier
            .fillMaxWidth()
            .heightIn(min = alto)
            .clip(RoundedCornerShape(50))
            .background(c.bg2)
            .clickable(enabled = !cargando, role = Role.Button, onClick = onClick)
            .padding(horizontal = 20.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.Center,
    ) {
        if (cargando) {
            CircularProgressIndicator(Modifier.size(20.dp), color = c.tx, strokeWidth = 2.dp)
            Spacer(Modifier.width(10.dp))
        } else if (icono != null) {
            V4Icono(icono, c.tx, tam = 20.dp)
            Spacer(Modifier.width(8.dp))
        }
        Text(texto, color = c.tx, style = V4Letra.Strong, textAlign = TextAlign.Center)
    }
}

/** «Cancelar» de las hojas (lámina 152): solo texto, en la tinta principal, con su zona de 48 dp. */
@Composable
internal fun V4BotonCancelar(onClick: () -> Unit, habilitado: Boolean = true) {
    val c = LocalV4.current
    Box(
        Modifier
            .fillMaxWidth()
            .heightIn(min = V4Dim.Tap)
            .clip(RoundedCornerShape(50))
            .clickable(enabled = habilitado, role = Role.Button, onClick = onClick)
            .padding(horizontal = 20.dp, vertical = 12.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text("Cancelar", color = if (habilitado) c.tx else c.tx3, style = V4Letra.Strong, textAlign = TextAlign.Center)
    }
}

/**
 * La hoja de las láminas 152: sobre el fondo de pantalla (los campos blancos se distinguen), asa corta y contenido que se desplaza.
 * Con `cerrable = false` (mientras se envía) no se deja bajar.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun V4HojaDeCuenta(onCerrar: () -> Unit, cerrable: Boolean = true, contenido: @Composable ColumnScope.() -> Unit) {
    val c = LocalV4.current
    val sePuedeCerrar by rememberUpdatedState(cerrable)
    val estado = rememberModalBottomSheetState(
        skipPartiallyExpanded = true,
        confirmValueChange = { nuevo -> sePuedeCerrar || nuevo != SheetValue.Hidden },
    )
    ModalBottomSheet(
        onDismissRequest = { if (sePuedeCerrar) onCerrar() },
        sheetState = estado,
        containerColor = c.bg,
        contentColor = c.tx,
        scrimColor = c.scrim,
        shape = RoundedCornerShape(topStart = V4Dim.RXl, topEnd = V4Dim.RXl),
        dragHandle = {
            Box(Modifier.padding(top = 12.dp, bottom = 16.dp).size(width = 40.dp, height = 5.dp).clip(CircleShape).background(c.line2))
        },
        contentWindowInsets = { WindowInsets(0, 0, 0, 0) },
    ) {
        BarrasDeLaVentanaDeHoja(oscura = c.oscuro)
        // Tope de altura: la hoja no sube hasta el reloj; lo que no cabe se desplaza.
        val tope = (LocalConfiguration.current.screenHeightDp.dp - WindowInsets.statusBars.asPaddingValues().calculateTopPadding() - 40.dp)
            .coerceAtLeast(240.dp)
        Column(
            Modifier
                .fillMaxWidth()
                .heightIn(max = tope)
                .navigationBarsPadding()
                .imePadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = V4Dim.Pad)
                .padding(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
            content = contenido,
        )
    }
}
