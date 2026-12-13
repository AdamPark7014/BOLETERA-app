package mx.boletera.mobile.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Logout
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.ConfirmationNumber
import androidx.compose.material.icons.outlined.Insights
import androidx.compose.material.icons.outlined.PointOfSale
import androidx.compose.material.icons.outlined.QrCodeScanner
import androidx.compose.material.icons.outlined.ShowChart
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.data.Perfil

/** Ícono y color propios de cada interfaz: el mismo en el menú, el perfil y el cambio de interfaz. */
fun iconoDePerfil(p: Perfil): ImageVector = when (p) {
    Perfil.COMPRADOR -> Icons.Outlined.ConfirmationNumber
    Perfil.ADMIN -> Icons.Outlined.Insights
    Perfil.PROMOTOR -> Icons.Outlined.ShowChart
    Perfil.TAQUILLA -> Icons.Outlined.PointOfSale
    Perfil.PUERTA -> Icons.Outlined.QrCodeScanner
}

fun colorDePerfil(p: Perfil): Color = when (p) {
    Perfil.COMPRADOR -> Color(0xFFA68A6B)
    Perfil.ADMIN -> Color(0xFF141414)
    Perfil.PROMOTOR -> Color(0xFF1E7A55)
    Perfil.TAQUILLA -> Color(0xFFD9901F)
    Perfil.PUERTA -> Color(0xFF15803D)
}

private fun descripcion(p: Perfil): String = when (p) {
    Perfil.COMPRADOR -> "Cartelera y tus boletos"
    Perfil.ADMIN -> "Ventas en vivo, eventos y órdenes"
    Perfil.PROMOTOR -> "Las ventas de tus eventos"
    Perfil.TAQUILLA -> "Vender y cobrar en ventanilla"
    Perfil.PUERTA -> "Escanear boletos en el acceso"
}

/**
 * Perfil del equipo: quién eres, de qué organización y a qué interfaz puedes pasar.
 * Lo comparten admin, promotor, taquilla y puerta para que cambiar de interfaz
 * sea siempre el mismo gesto.
 */
@Composable
fun PerfilEquipoScreen(
    nombre: String?,
    correo: String?,
    rol: String,
    organizacion: String?,
    perfilActual: Perfil,
    disponibles: List<Perfil>,
    onCambiar: (Perfil) -> Unit,
    onSalir: () -> Unit,
    extra: @Composable ColumnScope.() -> Unit = {},
) {
    val piel = LocalPiel.current
    val iniciales = (nombre ?: correo ?: "?")
        .split(' ', '@').filter { it.isNotBlank() }.take(2)
        .joinToString("") { it.first().uppercase() }
    Column(
        Modifier
            .fillMaxSize()
            .background(piel.fondo)
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp, vertical = 24.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(
                Modifier.size(72.dp).background(colorDePerfil(perfilActual), CircleShape),
                contentAlignment = Alignment.Center,
            ) {
                Text(iniciales, color = Color.White, fontSize = 26.sp, fontWeight = FontWeight.Bold)
            }
            Spacer(Modifier.width(16.dp))
            Column(Modifier.weight(1f)) {
                Text(nombre ?: "Sin nombre", color = piel.tinta, fontSize = 22.sp, fontWeight = FontWeight.Bold)
                Text(rol, color = piel.tintaSuave, fontSize = 16.sp)
                organizacion?.let { Text(it, color = piel.tintaSuave, fontSize = 15.sp) }
            }
        }
        correo?.let {
            Spacer(Modifier.height(8.dp))
            Text(it, color = piel.tintaSuave, fontSize = 15.sp)
        }

        if (disponibles.size > 1) {
            Spacer(Modifier.height(28.dp))
            Text("Cambiar de interfaz", color = piel.tinta, fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
            Spacer(Modifier.height(12.dp))
            disponibles.forEach { p ->
                val activo = p == perfilActual
                Row(
                    Modifier
                        .fillMaxWidth()
                        .padding(bottom = 10.dp)
                        .background(piel.superficie, RoundedCornerShape(16.dp))
                        .border(
                            if (activo) 2.dp else 1.dp,
                            if (activo) colorDePerfil(p) else piel.borde,
                            RoundedCornerShape(16.dp),
                        )
                        .clickable(role = Role.Button, enabled = !activo) { onCambiar(p) }
                        .heightIn(min = 64.dp)
                        .padding(horizontal = 14.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Box(
                        Modifier.size(40.dp).background(colorDePerfil(p), RoundedCornerShape(12.dp)),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(iconoDePerfil(p), contentDescription = null, tint = Color.White)
                    }
                    Spacer(Modifier.width(14.dp))
                    Column(Modifier.weight(1f)) {
                        Text(p.etiqueta, color = piel.tinta, fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
                        Text(descripcion(p), color = piel.tintaSuave, fontSize = 14.sp)
                    }
                    if (activo) {
                        Icon(Icons.Outlined.CheckCircle, contentDescription = "Abierta", tint = colorDePerfil(p))
                    }
                }
            }
        }

        extra()
        Spacer(Modifier.height(28.dp))
        OutlinedButton(
            onClick = onSalir,
            modifier = Modifier.fillMaxWidth().height(52.dp),
            shape = RoundedCornerShape(14.dp),
            colors = ButtonDefaults.outlinedButtonColors(contentColor = piel.tinta),
        ) {
            Icon(Icons.AutoMirrored.Outlined.Logout, contentDescription = null)
            Spacer(Modifier.width(8.dp))
            Text("Cerrar sesión", fontSize = 16.sp)
        }
    }
}
