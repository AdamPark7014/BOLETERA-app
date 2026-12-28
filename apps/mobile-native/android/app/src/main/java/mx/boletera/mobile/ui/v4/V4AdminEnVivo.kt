package mx.boletera.mobile.ui.v4

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.AccesoEnVivo
import mx.boletera.mobile.data.AdminOperacionApi
import mx.boletera.mobile.data.AnuncioDeReventa
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.LugaresDelEvento
import mx.boletera.mobile.data.ReventaDelEvento
import mx.boletera.mobile.data.UMBRAL_DE_SOBREPRECIO
import mx.boletera.mobile.data.boletosEnPalabras
import mx.boletera.mobile.data.importeDePago
import mx.boletera.mobile.data.textoDeSobreprecio
import mx.boletera.mobile.ui.admin.Carga
import mx.boletera.mobile.ui.admin.EstadoCarga
import mx.boletera.mobile.ui.admin.HojaDeGestion
import mx.boletera.mobile.ui.admin.rememberCarga

/*
 * Tres hojas de «Gestionar» para mirar un evento mientras pasa: el acceso, los lugares apartados y su reventa. No cambian nada.
 * Gemelas de `AdminOperacionExtraVistas.swift` de iPhone; las reglas viven en `data/EventoEnVivo.kt`.
 */

@Composable
internal fun V4HojaDeAcceso(ops: AdminOperacionApi, eventoId: String, eventoTitulo: String, alSinSesion: () -> Unit, onCerrar: () -> Unit) {
    // Cada 15 s mientras la hoja se ve: en la puerta cada minuto cuenta.
    val carga = rememberCarga("acceso-$eventoId", 15_000L, alSinSesion, recordar = true) { ops.acceso(eventoId) }
    HojaEnVivo("Acceso en vivo", eventoTitulo, carga, onCerrar) { a: AccesoEnVivo ->
        val c = LocalV4.current
        V4ResumenNegro("Ya entraron", FormatoEquipo.entero(a.entraron), "Faltan", FormatoEquipo.entero(a.sinEntrar))
        V4Tarjeta(relleno = PaddingValues(16.dp)) {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Box(Modifier.fillMaxWidth().height(8.dp).clip(RoundedCornerShape(4.dp)).background(c.bg2)) {
                    Box(Modifier.fillMaxWidth(a.avance).fillMaxHeight().background(v4Degradado("puerta")))
                }
                Text(a.resumen, color = c.tx2, style = V4Letra.Body)
            }
        }
        if (a.puntos.isNotEmpty()) {
            Seccion("Por puerta o zona")
            V4Tarjeta(relleno = PaddingValues(16.dp)) {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    a.puntos.forEach { V4RenglonDeDato(it.nombre, "${FormatoEquipo.entero(it.entradas)} · ${it.porcentaje} %") }
                }
            }
        }
    }
}

@Composable
internal fun V4HojaDeApartados(
    ops: AdminOperacionApi,
    eventoId: String,
    eventoTitulo: String,
    conOrdenes: Boolean,
    alSinSesion: () -> Unit,
    onCerrar: () -> Unit,
) {
    val carga = rememberCarga("apartados-$eventoId", 30_000L, alSinSesion, recordar = true) { ops.lugares(eventoId, conOrdenes) }
    HojaEnVivo("Apartados y cortesías", eventoTitulo, carga, onCerrar) { d: LugaresDelEvento ->
        val c = LocalV4.current
        V4ResumenNegro("Apartados ahora", FormatoEquipo.entero(d.apartados), "Disponibles", FormatoEquipo.entero(d.disponibles))
        V4Tarjeta(relleno = PaddingValues(16.dp)) {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                V4RenglonDeDato("Vendidos", "${FormatoEquipo.entero(d.vendidos)} de ${FormatoEquipo.entero(d.capacidad)}")
                V4RenglonDeDato("Bloqueados", FormatoEquipo.entero(d.bloqueados))
            }
        }
        if (d.zonas.isNotEmpty()) {
            Seccion("Apartados por zona")
            V4Tarjeta(relleno = PaddingValues(16.dp)) {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    d.zonas.forEach { (zona, n) -> V4RenglonDeDato(zona, FormatoEquipo.entero(n)) }
                }
            }
        }
        d.cortesias?.let { lista ->
            Seccion("Cortesías")
            V4Tarjeta(relleno = PaddingValues(16.dp)) {
                if (lista.isEmpty()) {
                    Text("Aún no hay. Se entregan desde la taquilla.", color = c.tx2, style = V4Letra.Body)
                } else {
                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        lista.forEach { V4RenglonDeDato(it.aNombreDe, boletosEnPalabras(it.boletos)) }
                    }
                }
            }
        }
    }
}

@Composable
internal fun V4HojaDeReventa(ops: AdminOperacionApi, eventoId: String, eventoTitulo: String, alSinSesion: () -> Unit, onCerrar: () -> Unit) {
    val carga = rememberCarga("reventa-$eventoId", 0L, alSinSesion, recordar = true) { ops.reventa(eventoId) }
    HojaEnVivo("Reventa", eventoTitulo, carga, onCerrar) { d: ReventaDelEvento ->
        if (d.activos == 0 && d.vendidos == 0) {
            V4Estado(glifo = V4Gl.CheckCircleFill, titulo = "Sin reventa", detalle = "Nadie ha puesto boletos de este evento.", modulo = "reventa")
        } else {
            CifrasDeReventa(d)
        }
    }
}

private const val MAXIMO_DE_ANUNCIOS = 12

@Composable
private fun CifrasDeReventa(d: ReventaDelEvento) {
    val c = LocalV4.current
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        V4ResumenNegro("A la venta", FormatoEquipo.entero(d.activos), "Revendidos", FormatoEquipo.entero(d.vendidos))
        V4Tarjeta(relleno = PaddingValues(16.dp)) {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                V4RenglonDeDato("Dinero de reventa", importeDePago(d.volumen, "MXN"))
                d.sobreprecioMedio?.let { V4RenglonDeDato("Sobreprecio promedio", textoDeSobreprecio(it)) }
                d.sobreprecioMaximo?.let { V4RenglonDeDato("El más alto", textoDeSobreprecio(it)) }
            }
        }
        if (d.enAlerta > 0) {
            val cuantos = if (d.enAlerta == 1) "1 anuncio pide" else "${d.enAlerta} anuncios piden"
            Text("$cuantos más de ${UMBRAL_DE_SOBREPRECIO.toInt()} % sobre el precio original.", color = c.warn, style = V4Letra.Label)
        }
        if (d.anuncios.isNotEmpty()) {
            Seccion("Anuncios")
            d.anuncios.take(MAXIMO_DE_ANUNCIOS).forEach { Anuncio(it) }
            if (d.anuncios.size > MAXIMO_DE_ANUNCIOS) {
                Text("Y ${d.anuncios.size - MAXIMO_DE_ANUNCIOS} más. Los de mayor sobreprecio van arriba.", color = c.tx2, style = V4Letra.Meta)
            }
        }
    }
}

@Composable
private fun Anuncio(a: AnuncioDeReventa) {
    val c = LocalV4.current
    V4Tarjeta(relleno = PaddingValues(16.dp)) {
        Column(Modifier.semantics(mergeDescendants = true) {}, verticalArrangement = Arrangement.spacedBy(10.dp)) {
            V4RenglonDeDato(a.zona, importeDePago(a.pedido, "MXN"), fuerte = true)
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                V4Insignia(textoDeSobreprecio(a.sobreprecio), if (a.enAlerta) V4Tono.Error else V4Tono.Neutro)
                val nota = listOfNotNull(
                    a.lugar,
                    when (a.ofertas) { 0 -> null; 1 -> "1 oferta"; else -> "${a.ofertas} ofertas" },
                ).joinToString(" · ")
                Text(nota, color = c.tx2, style = V4Letra.Meta, modifier = Modifier.weight(1f))
            }
        }
    }
}

@Composable
private fun Seccion(titulo: String) =
    Text(titulo, color = LocalV4.current.tx, style = V4Letra.Section, modifier = Modifier.semantics { heading() })

@Composable
private fun <T> HojaEnVivo(titulo: String, evento: String, carga: Carga<T>, onCerrar: () -> Unit, contenido: @Composable (T) -> Unit) {
    val alcance = rememberCoroutineScope()
    HojaDeGestion(titulo, evento, onCerrar) {
        V4Piel {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                when (val e = carga.estado) {
                    EstadoCarga.Cargando -> {
                        V4Esqueleto(Modifier.fillMaxWidth().height(98.dp), V4Dim.RXl)
                        V4Esqueleto(Modifier.fillMaxWidth().height(116.dp), V4Dim.RLg)
                    }
                    is EstadoCarga.Fallo -> V4ErrorAdmin(e.error, onReintentar = { alcance.launch { carga.cargar() } })
                    is EstadoCarga.Listo -> {
                        e.aviso?.let { V4AvisoDeActualizacion(it, e.actualizadoMs) }
                        contenido(e.dato)
                    }
                }
            }
        }
    }
}
