package mx.boletera.mobile.ui.visor3d

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** El evento «vecinos» del visor 3D (asientos disponibles de al lado) y el comando que los pide. */
class Visor3DVecinosTest {

    @Test fun `lee los dos vecinos y los deja en el modo asiento`() {
        val e = PuenteVisor3D.leerEvento("""{"tipo":"vecinos","asientoId":"B-2","anterior":"B-1","siguiente":"B-5"}""")
        assertEquals(EventoVisor3D.Modo(ModoVisor3D.SEAT, "B-2", VecinosVisor3D("B-1", "B-5")), e)
    }

    @Test fun `null apaga ese boton`() {
        val e = PuenteVisor3D.leerEvento("""{"tipo":"vecinos","asientoId":"B-2","anterior":null,"siguiente":"B-5"}""") as EventoVisor3D.Modo
        assertNull(e.vecinos?.anterior)
        assertEquals("B-5", e.vecinos?.siguiente)
        val sin = PuenteVisor3D.leerEvento("""{"tipo":"vecinos","asientoId":"B-2"}""") as EventoVisor3D.Modo
        assertEquals(VecinosVisor3D(null, null), sin.vecinos)
        // Un texto vacío tampoco es un vecino.
        val vacio = PuenteVisor3D.leerEvento("""{"tipo":"vecinos","asientoId":"B-2","anterior":"","siguiente":"B-3"}""") as EventoVisor3D.Modo
        assertNull(vacio.vecinos?.anterior)
    }

    @Test fun `sin asiento no hay evento`() {
        assertNull(PuenteVisor3D.leerEvento("""{"tipo":"vecinos","anterior":"B-1","siguiente":"B-5"}"""))
        assertNull(PuenteVisor3D.leerEvento("""{"tipo":"vecinos","asientoId":""}"""))
    }

    @Test fun `un modo normal no trae vecinos`() {
        val e = PuenteVisor3D.leerEvento("""{"tipo":"modo","modo":"seat","asientoId":"a1"}""") as EventoVisor3D.Modo
        assertNull(e.vecinos)
    }

    @Test fun `el comando manda menos uno o uno`() {
        assertEquals("btVisor.irAlVecino(-1)", PuenteVisor3D.jsVecino(-1))
        assertEquals("btVisor.irAlVecino(1)", PuenteVisor3D.jsVecino(1))
        assertEquals("btVisor.irAlVecino(1)", PuenteVisor3D.jsVecino(7))
        assertEquals("btVisor.irAlVecino(-1)", PuenteVisor3D.jsVecino(-3))
    }
}
