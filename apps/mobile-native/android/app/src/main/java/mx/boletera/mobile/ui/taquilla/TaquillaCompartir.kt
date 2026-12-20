package mx.boletera.mobile.ui.taquilla

import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Typeface
import android.net.Uri
import android.text.TextPaint
import android.text.TextUtils
import androidx.core.content.FileProvider
import mx.boletera.mobile.data.PosBoletoRecibo
import mx.boletera.mobile.data.PosComprador
import mx.boletera.mobile.data.PosRecibo
import mx.boletera.mobile.data.asuntoDeBoletos
import mx.boletera.mobile.data.celularParaWhatsApp
import mx.boletera.mobile.data.folioCorto
import mx.boletera.mobile.data.textoDeBoletos
import mx.boletera.mobile.ui.QrRenderer
import mx.boletera.mobile.ui.comun.abrirWhatsApp
import java.io.File

/**
 * T1/T4: dar el boleto en la mano. Cada boleto del recibo se dibuja como una imagen con su código QR (el mismo código que
 * la puerta lee) y se manda por WhatsApp, por correo o a la app que la persona elija. Las imágenes viven en el caché de la
 * app (carpeta `exportes`, que ya comparte el FileProvider del manifiesto) y las de más de un día se borran.
 *
 * No se imprime: la impresora Bluetooth es de Adam y no está en este alcance.
 */
internal object CompartirBoletos {

    private const val CARPETA = "exportes"
    private const val LADO_QR = 760
    private const val ANCHO = 1080
    private const val ALTO = 1480

    /** Un PNG por boleto. Devuelve las URIs ya listas para el `Intent`; vacío si no hubo cómo dibujarlas. */
    fun imagenesDe(ctx: Context, recibo: PosRecibo): List<Uri> {
        val carpeta = File(ctx.cacheDir, CARPETA).apply { mkdirs() }
        limpiarViejas(carpeta)
        val base = folioCorto(recibo.folio).filter { it.isLetterOrDigit() || it == '-' }.ifBlank { "orden" }
        return recibo.boletos.mapIndexedNotNull { i, b ->
            runCatching {
                val archivo = File(carpeta, "boleto-$base-${i + 1}.png")
                val mapa = dibujarBoleto(recibo, b, i + 1, recibo.boletos.size)
                archivo.outputStream().use { mapa.compress(Bitmap.CompressFormat.PNG, 100, it) }
                mapa.recycle()
                FileProvider.getUriForFile(ctx, "${ctx.packageName}.archivos", archivo)
            }.getOrNull()
        }
    }

    private fun limpiarViejas(carpeta: File) {
        val limite = System.currentTimeMillis() - 24L * 60 * 60 * 1000
        carpeta.listFiles()?.filter { it.name.startsWith("boleto-") && it.lastModified() < limite }?.forEach { it.delete() }
    }

    /** El boleto en blanco y negro (se ve igual en cualquier pantalla y se imprime bien desde el teléfono del cliente). */
    private fun dibujarBoleto(recibo: PosRecibo, boleto: PosBoletoRecibo, n: Int, de: Int): Bitmap {
        val mapa = Bitmap.createBitmap(ANCHO, ALTO, Bitmap.Config.ARGB_8888)
        val c = Canvas(mapa)
        c.drawColor(android.graphics.Color.WHITE)
        val negro = android.graphics.Color.BLACK
        val gris = android.graphics.Color.rgb(90, 90, 90)

        fun pintura(sp: Float, color: Int, negrita: Boolean = false, mono: Boolean = false) = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
            textSize = sp
            this.color = color
            typeface = when {
                mono -> Typeface.create(Typeface.MONOSPACE, if (negrita) Typeface.BOLD else Typeface.NORMAL)
                else -> Typeface.create(Typeface.DEFAULT, if (negrita) Typeface.BOLD else Typeface.NORMAL)
            }
            textAlign = Paint.Align.CENTER
        }

        fun linea(texto: String, y: Float, p: TextPaint) {
            val cabe = TextUtils.ellipsize(texto, p, ANCHO - 120f, TextUtils.TruncateAt.END).toString()
            c.drawText(cabe, ANCHO / 2f, y, p)
        }

        linea(recibo.evento.ifBlank { "Tus boletos" }, 150f, pintura(64f, negro, negrita = true))
        linea("Boleto $n de $de", 230f, pintura(46f, gris))
        val qr = QrRenderer.generar(boleto.codigo, LADO_QR)
        c.drawBitmap(qr, (ANCHO - LADO_QR) / 2f, 300f, null)
        qr.recycle()
        linea(boleto.lugar, 1160f, pintura(56f, negro, negrita = true))
        linea(boleto.codigo, 1245f, pintura(40f, negro, mono = true))
        if (recibo.folio.isNotBlank()) linea("Folio ${folioCorto(recibo.folio)}", 1325f, pintura(38f, gris))
        linea("Muestra este código en la entrada", 1405f, pintura(36f, gris))
        return mapa
    }

    private fun intentDeImagenes(ctx: Context, uris: List<Uri>, texto: String, asunto: String? = null): Intent {
        val varias = uris.size > 1
        val envio = Intent(if (varias) Intent.ACTION_SEND_MULTIPLE else Intent.ACTION_SEND).apply {
            type = if (uris.isEmpty()) "text/plain" else "image/png"
            putExtra(Intent.EXTRA_TEXT, texto)
            if (asunto != null) putExtra(Intent.EXTRA_SUBJECT, asunto)
            if (uris.isNotEmpty()) {
                if (varias) putParcelableArrayListExtra(Intent.EXTRA_STREAM, ArrayList(uris)) else putExtra(Intent.EXTRA_STREAM, uris[0])
                clipData = ClipData.newRawUri("Boletos", uris[0]).also { clip -> uris.drop(1).forEach { clip.addItem(ClipData.Item(it)) } }
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
        }
        return envio
    }

    /**
     * WhatsApp directo al chat del cliente, con las imágenes y el texto. Si WhatsApp no está (o no deja abrir el chat por
     * número) se abre el selector de apps con lo mismo. Devuelve false si no pudo abrir nada.
     */
    fun porWhatsApp(ctx: Context, recibo: PosRecibo, comprador: PosComprador, celular: String, enlace: String? = null, correoDeLaOrden: String = ""): Boolean {
        val texto = textoDeBoletos(recibo, comprador, enlace, correoDeLaOrden)
        val numero = celularParaWhatsApp(celular)
        val uris = imagenesDe(ctx, recibo)
        if (uris.isEmpty()) {
            // Sin imágenes, el mensaje con los códigos sale por el enlace de WhatsApp (o el selector si no hay número).
            return if (numero != null) {
                abrirWhatsApp(ctx, numero, texto)
                true
            } else {
                lanzar(ctx, Intent.createChooser(intentDeImagenes(ctx, uris, texto), "Enviar boletos"))
            }
        }
        for (paquete in listOf("com.whatsapp", "com.whatsapp.w4b")) {
            val intent = intentDeImagenes(ctx, uris, texto).apply {
                setPackage(paquete)
                if (numero != null) putExtra("jid", "$numero@s.whatsapp.net")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            if (lanzar(ctx, intent)) return true
        }
        return lanzar(ctx, Intent.createChooser(intentDeImagenes(ctx, uris, texto), "Enviar boletos"))
    }

    /** Correo con el asunto, el texto y los boletos adjuntos, dirigido al correo del cliente. */
    fun porCorreo(ctx: Context, recibo: PosRecibo, comprador: PosComprador, correo: String, enlace: String? = null, correoDeLaOrden: String = ""): Boolean {
        val uris = imagenesDe(ctx, recibo)
        val intent = intentDeImagenes(ctx, uris, textoDeBoletos(recibo, comprador, enlace, correoDeLaOrden), asuntoDeBoletos(recibo)).apply {
            type = "message/rfc822"
            if (correo.isNotBlank()) putExtra(Intent.EXTRA_EMAIL, arrayOf(correo.trim()))
        }
        return lanzar(ctx, Intent.createChooser(intent, "Enviar por correo"))
    }

    /** El selector de apps del teléfono (Mensajes, Drive, AirDrop de Android…). */
    fun otraApp(ctx: Context, recibo: PosRecibo, comprador: PosComprador, enlace: String? = null, correoDeLaOrden: String = ""): Boolean {
        val uris = imagenesDe(ctx, recibo)
        return lanzar(ctx, Intent.createChooser(intentDeImagenes(ctx, uris, textoDeBoletos(recibo, comprador, enlace, correoDeLaOrden)), "Enviar boletos"))
    }

    private fun lanzar(ctx: Context, intent: Intent): Boolean = try {
        if (ctx !is android.app.Activity) intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        ctx.startActivity(intent)
        true
    } catch (_: ActivityNotFoundException) {
        false
    } catch (_: SecurityException) {
        false
    }
}
