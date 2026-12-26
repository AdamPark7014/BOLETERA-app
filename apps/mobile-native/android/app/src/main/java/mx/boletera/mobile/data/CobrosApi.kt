package mx.boletera.mobile.data

import kotlinx.coroutines.CancellationException
import org.json.JSONObject
import java.net.URLEncoder

/** Las llamadas de Comisiones e IVA (ver `Cobros.kt`): el API fija la organización de quien entra. */
class CobrosApi(private val api: ApiClient) {
    private fun enc(s: String): String = URLEncoder.encode(s, "UTF-8")

    suspend fun conceptos(): ConceptosLeidos = parseConceptosDeCobro(api.get("pricing/charge-rules"))

    /** El IVA manda; si la organización no se deja leer, se enseña lo demás. */
    suspend fun tasas(organizacionId: String?): TasasLeidas {
        val iva = parseIvaDeCargos(api.get("pricing/rates"))
        val org = organizacionId?.takeIf { it.isNotBlank() }?.let {
            try {
                api.get("organization/${enc(it)}")
            } catch (e: CancellationException) {
                throw e
            } catch (_: Throwable) {
                null
            }
        }
        return tasasCon(iva, org)
    }

    suspend fun simular(cuerpo: JSONObject): SimulacionDeCobro = parseSimulacion(api.post("pricing/charge-rules/preview", cuerpo))

    suspend fun guardar(reglaId: String?, cuerpo: JSONObject) {
        if (reglaId == null) api.post("pricing/charge-rules", cuerpo) else api.patch("pricing/charge-rules/${enc(reglaId)}", cuerpo)
    }

    /** Apaga la regla propia y vuelve a valer la heredada; el API la conserva en el historial. */
    suspend fun volverALoHeredado(reglaId: String) {
        api.delete("pricing/charge-rules/${enc(reglaId)}")
    }

    suspend fun guardarIva(cuerpo: JSONObject) {
        api.patch("pricing/rates", cuerpo)
    }

    suspend fun guardarComisiones(organizacionId: String, cuerpo: JSONObject) {
        api.patch("organization/${enc(organizacionId)}", cuerpo)
    }
}
