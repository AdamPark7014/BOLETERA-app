package mx.boletera.mobile.data

import java.net.URLEncoder

// ───────────────────────── M-ADMIN-3 · «Mi organización»: quién ve qué ─────────────────────────
//
// Cada fila de Perfil › Mi organización sale solo a los roles que el API acepta; lo que daría 403 ni se dibuja
// (regla de Adam: «no deberían salir módulos a una cuenta si no puede acceder a ellos»). Las listas salen de los
// controladores (`admin/branding`, `admin/site-content`, `organization/:orgId`, `artists`, `events/:id/promoters`,
// `season`, `memberships`, `campaigns`). El rol PROMOTER figura en varios `@Roles`, pero el guard de roles lo rechaza en
// toda ruta que no sea de su portal (`promoter/*`), así que aquí nunca entra. El API vuelve a revisar cada llamada.

private fun rolEs(rol: String?, vararg roles: String): Boolean = rol?.trim()?.uppercase() in roles

/** `admin/branding` y `admin/site-content` (escritura) y `PATCH organization/:orgId`: la marca y los textos de la tienda. */
fun puedeVerMarca(rol: String?): Boolean = rolEs(rol, "ADMIN", "SUPER_ADMIN")

/** `GET artists`: el catálogo de artistas. La gerencia de recinto lo lee, no lo cambia. */
fun puedeVerArtistas(rol: String?): Boolean = rolEs(rol, "ADMIN", "SUPER_ADMIN", "VENUE_MANAGER")

/** `POST/PATCH/DELETE artists`. */
fun puedeEditarArtistas(rol: String?): Boolean = rolEs(rol, "ADMIN", "SUPER_ADMIN")

/** `events/:eventId/promoters`: dar de alta, cambiar la contraseña y quitar a un promotor de un evento. */
fun puedeGestionarPromotores(rol: String?): Boolean = rolEs(rol, "ADMIN", "SUPER_ADMIN")

/** `GET season/org/:orgId` y `GET memberships/organization/:orgId/…`: abonos y membresías. */
fun puedeVerAbonos(rol: String?): Boolean = rolEs(rol, "ADMIN", "SUPER_ADMIN", "VENUE_MANAGER")

/** Crear y cambiar abonos, planes y altas de miembros. */
fun puedeEditarAbonos(rol: String?): Boolean = rolEs(rol, "ADMIN", "SUPER_ADMIN")

/** `GET campaigns/list/:eventId`. */
fun puedeVerCupones(rol: String?): Boolean = rolEs(rol, "ADMIN", "SUPER_ADMIN", "VENUE_MANAGER")

/** `POST campaigns/create|publish|pause|resume|end`. */
fun puedeEditarCupones(rol: String?): Boolean = rolEs(rol, "ADMIN", "SUPER_ADMIN")

/** Las pantallas que cuelgan de Perfil › Mi organización (además de Equipo y Recintos, que ya existían). */
enum class DestinoDeOrganizacion(val titulo: String, val resumen: String) {
    MARCA("Marca y tienda", "Logo, color y textos de tu tienda, con vista previa"),
    ARTISTAS("Artistas", "El catálogo para armar los carteles"),
    PROMOTORES("Promotores", "Quién vende cada evento y su acceso"),
    ABONOS("Abonos y membresías", "Pases de temporada y planes de socios"),
}

/**
 * Los destinos que este rol puede abrir, en orden.
 *
 * `propiaId` es la organización de quien entra y `elegidaId` la que la plataforma (SUPER_ADMIN) eligió mirar. Marca, abonos y membresías
 * viajan con la organización en la ruta o en `?organizationId=` y siguen a la elegida. Artistas y promotores se resuelven en el servidor
 * con la organización del token (no hay forma de pedir otra): con otra elegida, o sin organización propia, no se ofrecen, porque
 * enseñarían datos de una organización con el rótulo de otra o un error.
 */
fun destinosDeOrganizacion(rol: String?, propiaId: String? = null, elegidaId: String? = null): List<DestinoDeOrganizacion> {
    val trabajo = organizacionDeTrabajo(propiaId, elegidaId)
    val enLaPropia = !propiaId.isNullOrBlank() && (elegidaId.isNullOrBlank() || elegidaId == propiaId)
    return buildList {
        if (puedeVerMarca(rol) && trabajo != null) add(DestinoDeOrganizacion.MARCA)
        if (puedeVerArtistas(rol) && enLaPropia) add(DestinoDeOrganizacion.ARTISTAS)
        if (puedeGestionarPromotores(rol) && enLaPropia) add(DestinoDeOrganizacion.PROMOTORES)
        if (puedeVerAbonos(rol) && trabajo != null) add(DestinoDeOrganizacion.ABONOS)
    }
}

/**
 * La organización con la que se habla. Quien administra una sola usa la suya (el API la saca del token) y no manda nada; la
 * plataforma (SUPER_ADMIN) puede mirar otra con `?organizationId=`. Si no hay ninguna (la plataforma sin organización propia y
 * sin haber elegido) devuelve null y la pantalla pide elegir una.
 */
fun organizacionDeTrabajo(propiaId: String?, elegidaId: String?): String? =
    elegidaId?.takeIf { it.isNotBlank() } ?: propiaId?.takeIf { it.isNotBlank() }

/** `?organizationId=…` solo cuando la elegida no es la propia; vacío en el caso normal. */
fun consultaDeOrganizacion(propiaId: String?, elegidaId: String?): String {
    val e = elegidaId?.takeIf { it.isNotBlank() } ?: return ""
    if (e == propiaId) return ""
    return "?organizationId=" + URLEncoder.encode(e, "UTF-8")
}
