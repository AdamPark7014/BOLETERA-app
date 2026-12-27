package mx.boletera.mobile.ui.comprador

import mx.boletera.mobile.data.Aparato
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.Marca
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.PlacaMarca
import mx.boletera.mobile.ui.comun.Tipo

/*
 * Actualizar la app (API `app/config`). Obligatoria: una sola pantalla, una sola acción, sin salida; lo único que dice además
 * del motivo es que los boletos guardados no se pierden. Disponible: una pastilla chica que se puede cerrar.
 */

/** Abre la ficha de la app en Google Play (la app de Play si está; si no, el navegador). */
fun abrirTienda(contexto: Context, urlTienda: String) {
    val intentos = buildList {
        if (urlTienda.startsWith("https://play.google.com/store/apps/details")) {
            add(Uri.parse("market://details?id=" + (Uri.parse(urlTienda).getQueryParameter("id") ?: contexto.packageName.removeSuffix(".debug"))))
        }
        add(Uri.parse(urlTienda))
    }
    for (uri in intentos) {
        try {
            contexto.startActivity(Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            return
        } catch (_: ActivityNotFoundException) {
            // Se prueba con el siguiente.
        }
    }
}

@Composable
fun ActualizarAppScreen(mensaje: String, urlTienda: String) {
    val piel = LocalPiel.current
    val contexto = LocalContext.current
    Box(Modifier.fillMaxSize().background(Marca.Fondo), contentAlignment = Alignment.Center) {
        Column(
            Modifier
                .widthIn(max = Adaptable.AnchoForma)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = Adaptable.Margen, vertical = Esp.XL),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            PlacaMarca(112.dp)
            Spacer(Modifier.height(Esp.XL))
            Text("Actualiza Black Ticket", style = Tipo.Titulo, color = piel.tinta, textAlign = TextAlign.Center)
            Text(
                mensaje,
                style = Tipo.Cuerpo,
                color = piel.tintaSuave,
                textAlign = TextAlign.Center,
                modifier = Modifier.padding(top = Esp.S),
            )
            Spacer(Modifier.height(Esp.XL))
            BotonBT("Actualizar", onClick = { abrirTienda(contexto, urlTienda) }, icono = Ph.ArrowCircleUp)
            Text(
                "Tus boletos guardados siguen en tu ${Aparato.nombre}.",
                style = Tipo.Secundario,
                color = piel.tintaSuave,
                textAlign = TextAlign.Center,
                modifier = Modifier.padding(top = Esp.M),
            )
        }
    }
}

/** «Hay una versión nueva · Actualizar ×»: una línea, sin tapar nada importante, y se puede cerrar. */
@Composable
fun AvisoDeVersion(mensaje: String, onActualizar: () -> Unit, onCerrar: () -> Unit, modifier: Modifier = Modifier) {
    val piel = LocalPiel.current
    Row(
        modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(percent = 50))
            .background(piel.superficie)
            .border(1.dp, piel.borde, RoundedCornerShape(percent = 50))
            .padding(start = Esp.M, end = Esp.Mini),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Esp.S),
    ) {
        Icon(Ph.ArrowCircleUp, null, tint = piel.acento, modifier = Modifier.size(22.dp))
        Text(
            mensaje,
            style = Tipo.Secundario,
            color = piel.tinta,
            maxLines = 1,
            overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f).padding(vertical = Esp.S),
        )
        Text(
            "Actualizar",
            style = Tipo.Secundario.copy(fontWeight = FontWeight.Bold),
            color = piel.acento,
            modifier = Modifier
                .heightIn(min = 48.dp)
                .clickable(role = Role.Button, onClick = onActualizar)
                .padding(horizontal = Esp.S)
                .wrapContentHeight(),
        )
        Box(
            Modifier.size(48.dp).clickable(role = Role.Button, onClickLabel = "Cerrar aviso", onClick = onCerrar),
            contentAlignment = Alignment.Center,
        ) { Icon(Ph.X, "Cerrar aviso", tint = piel.tintaSuave, modifier = Modifier.size(18.dp)) }
    }
}
