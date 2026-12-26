package mx.boletera.mobile.ui.mapa

import mx.boletera.mobile.data.OfferCard
import mx.boletera.mobile.ui.visor3d.ZonaPrecio3D

/*
 * El visor 3D y la compra hablan de asientos con las mismas reglas que el plano 2D (SeleccionAsientos.kt): una compra es de una
 * sola zona, hay un máximo de asientos por compra y la zona tiene que estar a la venta. La escena marca el asiento al tocarlo
 * (INTEGRAR.md: «la app manda»); lo que se decide aquí es si esa marca se queda o hay que corregirla.
 */

sealed interface Toque3D {
    /** La selección nueva, ya con las reglas aplicadas: va a la compra y se vuelve a pintar en la escena. */
    data class Cambio(val lista: List<AsientoElegido>, val zona: ZonaMapa) : Toque3D

    /** No se acepta (o no cambia nada): la escena vuelve a pintar `ids`. `mensaje` null = sin aviso. */
    data class Rechazo(val mensaje: String?, val ids: List<String>) : Toque3D
}

/**
 * Decide qué pasa cuando la escena avisa que tocaron un asiento. `seleccionado` es cómo quedó en la escena: si la compra
 * ya lo tenía así no hay nada que cambiar.
 */
fun resolverToque3D(
    zonas: MapaZonas,
    elegidos: List<AsientoElegido>,
    maximo: Int,
    asientoId: String,
    ofertaId: String?,
    seleccionado: Boolean,
): Toque3D {
    val ids = elegidos.map { it.id }
    val (zona, indice) = ubicarAsiento(zonas, asientoId, ofertaId) ?: return Toque3D.Rechazo(null, ids)
    val oferta = zona.oferta
    if (oferta == null || !zona.elegible) {
        return Toque3D.Rechazo(if (oferta == null) "Esa zona no está a la venta." else "Esa zona ya no tiene lugares.", ids)
    }
    if (elegidos.any { it.id == asientoId } == seleccionado) return Toque3D.Rechazo(null, ids)
    val a = zona.seccion.asientos ?: return Toque3D.Rechazo(null, ids)
    val nuevo = AsientoElegido(asientoId, oferta.id, nombreDeNegocio(zona), a.filas[indice], a.numeros[indice], a.palcos[indice], a.xs[indice], a.ys[indice])
    return when (val r = alternarAsiento(elegidos, nuevo, maximo)) {
        is ResultadoAlternar.Cambio -> Toque3D.Cambio(r.lista, zona)
        is ResultadoAlternar.Lleno -> Toque3D.Rechazo("Máximo ${r.maximo} asientos por compra.", ids)
    }
}

/** La zona y la posición de un asiento en ella: primero en la zona que dice la escena, y si no está ahí, en cualquiera. */
internal fun ubicarAsiento(zonas: MapaZonas, asientoId: String, ofertaId: String?): Pair<ZonaMapa, Int>? {
    fun en(z: ZonaMapa): Int = z.seccion.asientos?.ids?.indexOf(asientoId) ?: -1
    zonas.deOferta(ofertaId)?.let { z -> en(z).takeIf { it >= 0 }?.let { return z to it } }
    for (z in zonas.zonas) {
        val i = en(z)
        if (i >= 0) return z to i
    }
    return null
}

/** La zona de piso que tocaron en la escena (pista de pie): el id puede ser el de la sección o el de su oferta. */
fun zonaDePiso3D(zonas: MapaZonas, id: String): ZonaMapa? =
    zonas.zonas.firstOrNull { it.seccion.id == id || it.ofertaId == id || it.seccion.slug == id }

/**
 * Las zonas a la venta que se le dan a la escena. El color es el del plano 2D (el tramo de precio de la zona), así el 3D y el
 * plano dicen lo mismo; sin color, el visor reparte su paleta por precio. Una zona agotada llega con 0 lugares.
 * El precio es el final, con cargos e IVA: el mismo del plano, del resumen y del pago.
 */
fun zonasDeVisor3D(ofertas: List<OfferCard>, zonas: MapaZonas?): List<ZonaPrecio3D> =
    ofertas.filter { it.id.isNotBlank() }.map { o ->
        val tramo = zonas?.deOferta(o.id)?.tramo ?: -1
        val color = zonas?.tramos?.getOrNull(tramo)?.color?.let { "#%06X".format(it and 0xFFFFFFL) }
        ZonaPrecio3D(
            id = o.id,
            zona = o.zone.orEmpty(),
            nombre = o.name.takeIf { it.isNotBlank() },
            precio = o.desglose?.total ?: o.allInPrice,
            disponibles = if (o.agotada) 0 else o.remainingQuantity,
            color = color,
        )
    }
