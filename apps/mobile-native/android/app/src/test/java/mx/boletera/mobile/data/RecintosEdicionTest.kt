package mx.boletera.mobile.data

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNotSame
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

/** El motor de edición del mapa (puerto de `packages/venue-engine/src/ai-edit.ts`) sobre un teatro chico. */
class RecintosEdicionTest {

    /** Teatro de prueba: escenario arriba (y < 0), Platea de 4 filas × 10 y Balcón de 3 × 8 más lejos, y una pista de pie. */
    private fun teatro(): MapaEditable {
        fun zona(id: String, nombre: String, color: String, filas: Int, columnas: Int, y0: Double, x0: Double): JSONObject {
            val asientos = JSONArray()
            for (f in 0 until filas) for (c in 0 until columnas) {
                val fila = ('A' + f).toString()
                val x = x0 + c * 22.0
                val y = y0 + f * 36.0
                asientos.put(
                    JSONObject().put("id", "$id-$fila-${c + 1}").put("label", "$fila-${c + 1}").put("row", fila)
                        .put("x", x).put("y", y).put("elevation", 0.0)
                        .put("position", JSONObject().put("x", x).put("y", 0.0).put("z", y)),
                )
            }
            return JSONObject().put("id", id).put("name", nombre).put("slug", nombre.lowercase()).put("color", color).put("seats", asientos)
        }
        val pista = JSONObject().put("id", "pista").put("name", "Pista").put("slug", "pista").put("color", "#3fb58f").put("capacity", 300)
            .put("shape", JSONObject().put("points", JSONArray().put(JSONArray().put(400).put(0)).put(JSONArray().put(800).put(0)).put(JSONArray().put(800).put(200)).put(JSONArray().put(400).put(200))))
            .put("seats", JSONArray())
        val mapa = JSONObject()
            .put("version", 3)
            .put("viewport", JSONObject().put("width", 900).put("height", 600))
            .put("venue", JSONObject().put("scale", 40).put("stage", JSONObject().put("x", -100).put("y", -200).put("width", 200).put("depth", 60).put("kind", "stage"))
                .put("levels", JSONArray().put(JSONObject().put("id", "piso").put("name", "Piso"))))
            .put("sections", JSONArray().put(zona("p", "Platea", "#d4af37", 4, 10, 0.0, -100.0)).put(zona("b", "Balcón", "#5b8def", 3, 8, 300.0, -80.0)).put(pista))
        return MapaEditable.desdeJson(mapa)
    }

    private fun aplicar(m: MapaEditable, vararg ops: OpEdicion) = MotorDeMapa.aplicar(m, ops.toList(), prefijo = "t")

    @Test fun `el mapa conserva lo que no toca al guardar y leer otra vez`() {
        val m = teatro()
        val otra = MapaEditable.desdeJson(m.aJson())
        assertEquals(3, otra.zonas.size)
        assertEquals(40 + 24 + 300, otra.capacidad)
        assertEquals("piso", otra.raiz.getJSONObject("venue").getJSONArray("levels").getJSONObject(0).getString("id"))
        assertEquals(40.0, otra.escala, 0.0)
        assertFalse(otra.aJson().getJSONArray("sections").getJSONObject(0).isNull("seats"))
    }

    @Test fun `zona de pie cuenta su aforo y la de butacas sus butacas`() {
        val m = teatro()
        assertEquals(40, m.zonas[0].capacidad)
        assertTrue(m.zonas[0].conButacas)
        assertEquals(300, m.zonas[2].capacidad)
        assertFalse(m.zonas[2].conButacas)
    }

    @Test fun `renombrar cambia nombre y slug y deja lo demas igual`() {
        val r = aplicar(teatro(), OpEdicion.Renombrar("z1", "Luneta Oro"))
        assertEquals("Luneta Oro", r.mapa.zonas[0].nombre)
        assertEquals("luneta-oro", r.mapa.zonas[0].slug)
        assertEquals(40, r.mapa.zonas[0].capacidad)
        assertEquals(1, r.hecho.size)
        assertTrue(r.hecho[0].contains("Luneta Oro"))
    }

    @Test fun `recolorear acepta solo hexadecimal de seis cifras`() {
        val r = aplicar(teatro(), OpEdicion.Recolorear("z2", "#e0627a"))
        assertEquals("#e0627a", r.mapa.zonas[1].color)
        val directo = MotorDeMapa.recolorear(teatro(), "p", "rojo")
        assertEquals("#d4af37", directo.zonas[0].color)
    }

    @Test fun `quitar una zona la saca del mapa`() {
        val r = aplicar(teatro(), OpEdicion.Quitar("z2"))
        assertEquals(listOf("Platea", "Pista"), r.mapa.zonas.map { it.nombre })
        assertTrue(r.hecho[0].contains("24 lugares"))
    }

    @Test fun `una zona que ya no existe se omite sin romper el resto`() {
        val r = aplicar(teatro(), OpEdicion.Quitar("z9"), OpEdicion.Renombrar("z1", "VIP"))
        assertEquals("VIP", r.mapa.zonas[0].nombre)
        assertEquals(1, r.omitido.size)
    }

    @Test fun `fijar aforo mayor agrega filas atras con la forma de la ultima`() {
        val r = aplicar(teatro(), OpEdicion.Capacidad("z1", 55))
        assertEquals(55, r.mapa.zonas[0].capacidad)
        val ids = r.mapa.zonas[0].asientos.map { it.id }
        assertEquals(ids.size, ids.toSet().size)
        val ys = r.mapa.zonas[0].asientos.map { it.y }
        assertTrue(ys.max() > 108.0)
    }

    @Test fun `fijar aforo menor quita las butacas del fondo`() {
        val r = aplicar(teatro(), OpEdicion.Capacidad("z1", 25))
        assertEquals(25, r.mapa.zonas[0].capacidad)
        assertTrue(r.mapa.zonas[0].asientos.all { it.y <= 72.0 })
    }

    @Test fun `fijar aforo de una zona de pie solo cambia el numero`() {
        val r = aplicar(teatro(), OpEdicion.Capacidad("z3", 450))
        assertEquals(450, r.mapa.zonas[2].capacidad)
        assertFalse(r.mapa.zonas[2].conButacas)
    }

    @Test fun `agregar filas atras suma una fila entera y las etiquetas siguen`() {
        val r = aplicar(teatro(), OpEdicion.MasFilas("z1", 2, LadoFila.ATRAS))
        val z = r.mapa.zonas[0]
        assertEquals(60, z.capacidad)
        assertEquals(listOf("A", "B", "C", "D", "E", "F"), z.asientos.mapNotNull { it.fila }.distinct())
        assertEquals(10, z.asientos.count { it.fila == "F" })
    }

    @Test fun `agregar filas empuja la zona de atras en vez de encimarla`() {
        val antes = teatro()
        val r = aplicar(antes, OpEdicion.MasFilas("z1", 8, LadoFila.ATRAS))
        assertEquals(120, r.mapa.zonas[0].capacidad)
        val yAntes = antes.zonas[1].asientos.minOf { it.y }
        val yAhora = r.mapa.zonas[1].asientos.minOf { it.y }
        assertTrue("el balcón debía recorrerse: $yAntes → $yAhora", yAhora > yAntes)
        assertTrue(r.hecho.any { it.contains("recorri") })
        assertTrue(r.omitido.none { it.contains("encimadas") })
    }

    @Test fun `quitar la ultima fila deja una fila menos`() {
        val r = aplicar(teatro(), OpEdicion.MenosFilas("z1", 1, LadoFila.ATRAS))
        assertEquals(30, r.mapa.zonas[0].capacidad)
        assertFalse(r.mapa.zonas[0].asientos.any { it.fila == "D" })
    }

    @Test fun `no se quitan mas filas de las que hay`() {
        val r = aplicar(teatro(), OpEdicion.MenosFilas("z1", 4, LadoFila.ATRAS))
        assertTrue(r.hecho.isEmpty())
        assertEquals(1, r.omitido.size)
        assertEquals(40, r.mapa.zonas[0].capacidad)
    }

    @Test fun `mover lejos del escenario desplaza en metros por la escala`() {
        val antes = teatro()
        val r = aplicar(antes, OpEdicion.Mover("z2", LadoMover.LEJOS_DEL_ESCENARIO, 5.0))
        val dy = r.mapa.zonas[1].asientos[0].y - antes.zonas[1].asientos[0].y
        assertEquals(200.0, dy, 0.001)
        // La posición 3D acompaña al plano (z del 3D es la y del plano).
        val p = r.mapa.zonas[1].asientos[0].json.getJSONObject("position")
        assertEquals(r.mapa.zonas[1].asientos[0].y, p.getDouble("z"), 0.001)
    }

    @Test fun `convertir butacas a de pie arma un contorno y quita las butacas`() {
        val r = aplicar(teatro(), OpEdicion.Convertir("z2", false, null))
        val z = r.mapa.zonas[1]
        assertFalse(z.conButacas)
        assertEquals(24, z.capacidad)
        assertEquals(4, z.forma.size)
    }

    @Test fun `convertir de pie a butacas arma la reticula con el aforo pedido`() {
        val r = aplicar(teatro(), OpEdicion.Convertir("z3", true, 120))
        val z = r.mapa.zonas[2]
        assertTrue(z.conButacas)
        assertEquals(120, z.asientos.size)
        assertEquals(120, z.asientos.map { it.id }.toSet().size)
    }

    @Test fun `unir dos zonas con butacas deja una sola sin ids repetidos`() {
        val r = aplicar(teatro(), OpEdicion.Unir(listOf("z1", "z2"), "Luneta"))
        assertEquals(listOf("Luneta", "Pista"), r.mapa.zonas.map { it.nombre })
        assertEquals(64, r.mapa.zonas[0].capacidad)
        val ids = r.mapa.zonas[0].asientos.map { it.id }
        assertEquals(ids.size, ids.toSet().size)
        // Las dos zonas tenían fila A: la segunda recibe otra etiqueta para que no haya butacas repetidas.
        val pares = r.mapa.zonas[0].asientos.map { it.fila + "|" + it.etiqueta }
        assertEquals(pares.size, pares.toSet().size)
    }

    @Test fun `no se unen zonas de pie`() {
        val r = aplicar(teatro(), OpEdicion.Unir(listOf("z1", "z3"), "Mezcla"))
        assertEquals(3, r.mapa.zonas.size)
        assertTrue(r.omitido.isNotEmpty())
    }

    @Test fun `zona nueva con butacas queda sin encimar a las demas`() {
        val r = aplicar(teatro(), OpEdicion.NuevaZona("Palco VIP", true, 24, "z1", LadoNueva.DERECHA, null))
        assertEquals(4, r.mapa.zonas.size)
        val nueva = r.mapa.zonas[3]
        assertEquals("Palco VIP", nueva.nombre)
        assertEquals(24, nueva.capacidad)
        assertEquals("palco-vip", nueva.slug)
        assertTrue(r.omitido.none { it.contains("encimadas") })
        assertTrue("debía quedar a la derecha de Platea", nueva.asientos.minOf { it.x } > teatro().zonas[0].asientos.maxOf { it.x } - 1)
    }

    @Test fun `zona nueva de pie lleva contorno y aforo`() {
        val r = aplicar(teatro(), OpEdicion.NuevaZona("General", false, 500, null, LadoNueva.ATRAS, "#a678f0"))
        val z = r.mapa.zonas.last()
        assertFalse(z.conButacas)
        assertEquals(500, z.capacidad)
        assertEquals("#a678f0", z.color)
        assertEquals(4, z.forma.size)
    }

    @Test fun `plazas accesibles marcan silla y acompanante`() {
        val r = aplicar(teatro(), OpEdicion.Accesibles("z1", 2))
        val z = r.mapa.zonas[0]
        assertEquals(2, z.asientos.count { it.esSillaDeRuedas })
        assertEquals(4, z.asientos.count { it.esAccesible })
        val silla = z.asientos.first { it.esSillaDeRuedas }
        val acompanante = silla.json.getJSONObject("metadata").getJSONArray("companionSeatIds").getString(0)
        assertTrue(z.asientos.first { it.id == acompanante }.json.getJSONObject("metadata").getString("companionOf") == silla.id)
    }

    @Test fun `una tanda aplica las operaciones en orden y las claves hablan del mapa original`() {
        val r = aplicar(teatro(), OpEdicion.Quitar("z1"), OpEdicion.Renombrar("z2", "Balcón alto"))
        assertEquals(listOf("Balcón alto", "Pista"), r.mapa.zonas.map { it.nombre })
    }

    @Test fun `rehacer todo se devuelve para confirmar y no toca el mapa`() {
        val m = teatro()
        val r = aplicar(m, OpEdicion.Reconstruir(PlantillaMapa.ARENA, 5000, null, emptyList()))
        assertNotNull(r.reconstruir)
        assertSame(m, r.mapa)
    }

    @Test fun `una tanda sin cambios devuelve el mismo mapa`() {
        val m = teatro()
        val r = aplicar(m, OpEdicion.Quitar("z7"))
        assertSame(m, r.mapa)
        assertTrue(r.hecho.isEmpty())
    }

    @Test fun `pasar de 120000 lugares se rechaza`() {
        val r = aplicar(teatro(), OpEdicion.Capacidad("z3", 60_000), OpEdicion.NuevaZona("Enorme", false, 60_000, null, LadoNueva.ATRAS, null))
        assertEquals(364, r.mapa.capacidad)
        assertTrue(r.omitido.any { it.contains("120,000") || it.contains("120.000") || it.contains("120") })
    }

    @Test fun `resumen para la IA dice cerca o lejos del escenario y el lado`() {
        val res = MotorDeMapa.resumir(teatro())
        assertEquals(3, res.size)
        assertEquals("Platea", res[0].nombre)
        assertTrue(res[0].conButacas)
        assertEquals(4, res[0].filas)
        assertEquals(40, res[0].capacidad)
        assertFalse(res[2].conButacas)
        assertTrue(res[0].lugar.startsWith("cerca del escenario"))
        assertTrue(res[1].lugar.startsWith("al fondo") || res[1].lugar.startsWith("en medio"))
    }

    @Test fun `leer operaciones descarta lo que no cuadra`() {
        val crudo = JSONArray(
            """[
              {"op":"rename","zone":"z1","name":"VIP"},
              {"op":"rename","zone":"z9","name":"Fuera"},
              {"op":"recolor","zone":"z2","color":"rojo"},
              {"op":"recolor","zone":"z2","color":"#aabbcc"},
              {"op":"remove_rows","zone":"z1","count":2,"side":"front"},
              {"op":"move","zone":"z2","side":"left","meters":3.5},
              {"op":"move","zone":"z2","side":"arriba","meters":3},
              {"op":"merge","zones":["z1","z2"],"name":"Luneta"},
              {"op":"merge","zones":["z1"],"name":"Sola"},
              {"op":"add_zone","name":"Palco","seated":true,"count":12,"near":"z1","side":"right"},
              {"op":"hackear","zone":"z1"},
              {"op":"set_capacity","zone":"z1","count":99999999}
            ]""",
        )
        val ops = leerOperaciones(crudo, 3)
        assertEquals(6, ops.size)
        assertTrue(ops[0] is OpEdicion.Renombrar)
        assertEquals("#aabbcc", (ops[1] as OpEdicion.Recolorear).color)
        assertEquals(LadoFila.FRENTE, (ops[2] as OpEdicion.MenosFilas).lado)
        assertEquals(LadoMover.IZQUIERDA, (ops[3] as OpEdicion.Mover).lado)
        assertEquals(listOf("z1", "z2"), (ops[4] as OpEdicion.Unir).zonas)
        assertEquals(LadoNueva.DERECHA, (ops[5] as OpEdicion.NuevaZona).lado)
    }

    @Test fun `leer operaciones sin arreglo devuelve vacio`() {
        assertTrue(leerOperaciones(null, 3).isEmpty())
    }

    @Test fun `el resultado recalcula el encuadre del mapa`() {
        val r = aplicar(teatro(), OpEdicion.Renombrar("z1", "X"))
        val vp = r.mapa.raiz.getJSONObject("viewport")
        assertTrue(vp.has("minX"))
        assertTrue(vp.getDouble("width") >= 80.0)
    }

    @Test fun `slugs repetidos se vuelven unicos`() {
        val r = aplicar(teatro(), OpEdicion.Renombrar("z1", "Balcón"))
        val slugs = r.mapa.zonas.map { it.slug }
        assertEquals(slugs.size, slugs.toSet().size)
    }

    @Test fun `renombrar directo ignora un nombre vacio`() {
        val m = teatro()
        assertSame(m, MotorDeMapa.renombrar(m, "p", "   "))
        assertEquals("Oro", MotorDeMapa.renombrar(m, "p", " Oro ").zonas[0].nombre)
    }

    @Test fun `historial deshace y rehace sin perder el guardado`() {
        val base = teatro()
        var h = HistorialMapa(base)
        assertFalse(h.sinGuardar)
        h = h.registrar(MotorDeMapa.renombrar(base, "p", "Uno"), "Nombre")
        assertTrue(h.sinGuardar)
        assertTrue(h.puedeDeshacer)
        assertEquals("Nombre", h.etiquetaDeshacer)
        h = h.deshacer()
        assertSame(base, h.actual)
        assertFalse(h.sinGuardar)
        assertTrue(h.puedeRehacer)
        h = h.rehacer()
        assertEquals("Uno", h.actual.zonas[0].nombre)
        assertFalse(h.puedeRehacer)
    }

    @Test fun `un cambio nuevo borra lo que se podia rehacer y el tope es 50`() {
        val base = teatro()
        var h = HistorialMapa(base)
        for (i in 1..60) h = h.registrar(MotorDeMapa.renombrar(h.actual, "p", "N$i"), "c$i")
        var pasos = 0
        while (h.puedeDeshacer) { h = h.deshacer(); pasos += 1 }
        assertEquals(HistorialMapa.MAXIMO, pasos)
        h = h.rehacer()
        h = h.registrar(MotorDeMapa.renombrar(h.actual, "p", "Otro"), "otro")
        assertFalse(h.puedeRehacer)
    }

    @Test fun `guardado marca el mapa como al dia y se puede deshacer hasta lo anterior`() {
        val base = teatro()
        var h = HistorialMapa(base)
        val nuevo = MotorDeMapa.renombrar(base, "p", "Plantilla")
        h = h.guardadoComo(nuevo, "Plantilla nueva")
        assertFalse(h.sinGuardar)
        assertTrue(h.puedeDeshacer)
        h = h.deshacer()
        assertTrue("al deshacer lo guardado, el teléfono ya no coincide con el servidor", h.sinGuardar)
        assertNotSame(nuevo, h.actual)
    }

    @Test fun `silueta resume cada zona y sobrevive guardarla y leerla`() {
        val s = Silueta.de(teatro())
        assertEquals(3, s.zonas.size)
        assertTrue(s.zonas[0].contorno.size in 3..40)
        assertEquals(4, s.escenario.size)
        val otra = Silueta.deTexto(s.aTexto())
        assertNotNull(otra)
        assertEquals(s.zonas.size, otra!!.zonas.size)
        assertEquals(s.ancho, otra.ancho, 0.01)
        assertNull(Silueta.deTexto("no es json"))
    }

    @Test fun `el casco convexo de una nube cuadrada son sus cuatro esquinas`() {
        val nube = listOf(Punto(0.0, 0.0), Punto(10.0, 0.0), Punto(10.0, 10.0), Punto(0.0, 10.0), Punto(5.0, 5.0), Punto(3.0, 7.0))
        assertEquals(4, Silueta.casco(nube).size)
    }
}
