package mx.boletera.mobile.ui.admin.eventos

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import mx.boletera.mobile.data.BorradorDeEvento
import mx.boletera.mobile.data.CampoDelBorrador
import mx.boletera.mobile.data.Dinero
import mx.boletera.mobile.data.FaltaDelBorrador
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.FormatoNumero
import mx.boletera.mobile.data.GrupoDePrecio
import mx.boletera.mobile.data.LecturaDelPlano
import mx.boletera.mobile.data.gruposDePrecio
import mx.boletera.mobile.data.ponerEnLasQueFaltan
import mx.boletera.mobile.data.ponerPrecio
import mx.boletera.mobile.data.precioParaLasDemas
import mx.boletera.mobile.data.sePuedenSeparar
import mx.boletera.mobile.data.textoDeCupoDeZona
import mx.boletera.mobile.ui.comprador.letraGrande
import mx.boletera.mobile.ui.v4.LocalV4
import mx.boletera.mobile.ui.v4.V4Boton
import mx.boletera.mobile.ui.v4.V4CampoForm
import mx.boletera.mobile.ui.v4.V4Dim
import mx.boletera.mobile.ui.v4.V4Esqueleto
import mx.boletera.mobile.ui.v4.V4EstiloBoton
import mx.boletera.mobile.ui.v4.V4Gl
import mx.boletera.mobile.ui.v4.V4Letra
import mx.boletera.mobile.ui.v4.V4Linea
import mx.boletera.mobile.ui.v4.V4TarjetaDeFormulario

/**
 * «Zonas y precios» de un recinto con plano: cada zona ya trae su nombre y sus lugares y solo se escribe su precio, como en el panel web.
 * Las secciones de una misma gradería van en un solo campo hasta que se pidan por separado.
 */
@Composable
internal fun TarjetaPreciosDelPlano(
    b: BorradorDeEvento,
    onCambio: (BorradorDeEvento) -> Unit,
    faltas: List<FaltaDelBorrador>,
    mostrar: Boolean,
    lectura: LecturaDelPlano,
    alReleer: () -> Unit,
    modifier: Modifier = Modifier,
    conTitulo: Boolean = true,
) {
    val c = LocalV4.current
    var separadas by rememberSaveable(b.recintoId) { mutableStateOf(false) }
    V4TarjetaDeFormulario(
        "Zonas y precios".takeIf { conTitulo },
        modifier,
        subtitulo = "Precio por boleto, sin cargo por servicio ni IVA.",
        separacion = 14.dp,
    ) {
        if (!conTitulo) Text("Precio por boleto, sin cargo por servicio ni IVA.", color = c.tx2, style = V4Letra.Label)
        when (lectura) {
            LecturaDelPlano.LEYENDO -> repeat(3) { V4Esqueleto(Modifier.fillMaxWidth().height(56.dp), radio = V4Dim.RMd) }
            LecturaDelPlano.FALLO -> {
                Text("No se pudo leer el plano del recinto.", color = c.bad, style = V4Letra.LabelStrong)
                V4Boton("Reintentar", alReleer, estilo = V4EstiloBoton.Secundario, icono = V4Gl.ArrowClockwise)
            }
            else -> {
                OrigenesDeLaIa(b, "zones" to "Zonas")
                val grupos = gruposDePrecio(b.zonas, separadas)
                grupos.forEachIndexed { i, g ->
                    key(g.indices.first(), g.indices.size) {
                        if (i > 0) V4Linea()
                        FilaDePrecio(
                            g,
                            error = faltaDe(faltas, CampoDelBorrador.ZONAS, mostrar, g.indices.first())?.let { "Escribe el precio." },
                            ultima = i == grupos.lastIndex,
                        ) { onCambio(ponerPrecio(b, g.indices, it)) }
                    }
                }
                precioParaLasDemas(grupos)?.let { precio ->
                    V4Boton(
                        "Poner ${Dinero.pesosAuto(precio)} a las demás",
                        { onCambio(ponerEnLasQueFaltan(b, precio)) },
                        estilo = V4EstiloBoton.Secundario,
                    )
                }
                if (sePuedenSeparar(b.zonas, separadas)) {
                    V4Boton("Poner precio por sección", { separadas = true }, estilo = V4EstiloBoton.Texto)
                }
                Text("${FormatoEquipo.entero(b.cupoTotal)} lugares en el plano", color = c.tx2, style = V4Letra.Label)
            }
        }
        if (b.notaDePrecios.isNotBlank()) Text(b.notaDePrecios, color = c.tx2, style = V4Letra.Label)
    }
}

/** Una zona del plano: nombre y lugares a la izquierda, su precio a la derecha (abajo con letra grande). */
@Composable
private fun FilaDePrecio(g: GrupoDePrecio, error: String?, ultima: Boolean, onPrecio: (Double) -> Unit) {
    val c = LocalV4.current
    var escrito by remember { mutableStateOf("") }
    // Lo que se teclea manda mientras diga lo mismo que el borrador; si el precio cambió por otro lado, se escribe el nuevo.
    val texto = when {
        (FormatoNumero.leer(escrito) ?: 0.0) == g.precio -> escrito
        g.precio > 0 -> FormatoNumero.sinCerosDeMas(g.precio)
        else -> ""
    }
    val nombre: @Composable (Modifier) -> Unit = { m ->
        Column(m) {
            Text(g.etiqueta, color = c.tx, style = V4Letra.Strong)
            Text(textoDeCupoDeZona(g.lugares), color = c.tx2, style = V4Letra.Meta)
        }
    }
    val campo: @Composable (Modifier) -> Unit = { m ->
        V4CampoForm(
            valor = texto,
            onCambio = { nuevo ->
                val limpio = precioMientrasSeEscribe(nuevo)
                escrito = limpio
                onPrecio(FormatoNumero.leer(limpio) ?: 0.0)
            },
            etiqueta = "Precio de ${g.etiqueta}",
            modifier = m,
            error = error,
            etiquetaVisible = false,
            prefijo = "$",
            teclado = KeyboardOptions(keyboardType = KeyboardType.Decimal, imeAction = if (ultima) ImeAction.Done else ImeAction.Next),
        )
    }
    if (letraGrande()) {
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) { nombre(Modifier); campo(Modifier) }
    } else {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
            nombre(Modifier.weight(1f).padding(vertical = 4.dp))
            campo(Modifier.width(140.dp))
        }
    }
}

/** Dígitos y un solo punto (la coma cuenta como punto), hasta 7 enteros y 2 decimales. */
internal fun precioMientrasSeEscribe(texto: String): String {
    val limpio = texto.replace(',', '.').filter { it in '0'..'9' || it == '.' }
    val enteros = limpio.substringBefore('.').take(7)
    return if ('.' in limpio) enteros + "." + limpio.substringAfter('.').replace(".", "").take(2) else enteros
}
