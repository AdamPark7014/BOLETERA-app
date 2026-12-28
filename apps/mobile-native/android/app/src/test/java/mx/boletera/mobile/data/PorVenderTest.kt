package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Test

class PorVenderTest {
    @Test fun sumaLoDisponiblePorFamiliaYPoneArribaLoQueMasDineroFalta() {
        val p = porVender(
            listOf(
                ZonaResumen("z1", "Platea 101", 1800.0, capacidad = 100, vendidos = 60, retenidos = 1, disponibles = 39, ingreso = 0.0),
                ZonaResumen("z2", "Platea 102 · Visibilidad limitada", 1500.0, capacidad = 50, vendidos = 10, retenidos = 0, disponibles = 40, ingreso = 0.0),
                ZonaResumen("z3", "General", 600.0, capacidad = 400, vendidos = 36, retenidos = 0, disponibles = 364, ingreso = 0.0),
                ZonaResumen("z4", "Palco", 5000.0, capacidad = 10, vendidos = 10, retenidos = 0, disponibles = 0, ingreso = 0.0),
            ),
        )
        assertEquals(443, p.disponibles)
        assertEquals(348_600.0, p.importe, 0.001)
        assertEquals(listOf("General", "Platea", "Palco"), p.zonas.map { it.zona })
        assertEquals("443 boletos a precio de lista · 1 apartado ahora", p.detalle)
    }
}
