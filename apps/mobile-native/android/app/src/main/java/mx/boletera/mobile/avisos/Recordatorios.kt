package mx.boletera.mobile.avisos

import android.Manifest
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import mx.boletera.mobile.MainActivity
import mx.boletera.mobile.R
import mx.boletera.mobile.data.EventoRecordable
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.Recordatorio
import mx.boletera.mobile.data.TipoDeRecordatorio
import mx.boletera.mobile.data.eventosAJson
import mx.boletera.mobile.data.eventosDeJson
import mx.boletera.mobile.data.horaDelAviso
import mx.boletera.mobile.data.planDeRecordatorios
import mx.boletera.mobile.data.textoDeRecordatorio

/**
 * Recordatorios locales de eventos: un día antes y dos horas antes, con `AlarmManager` (aproximado: no pide el permiso de
 * alarmas exactas y a la persona le da igual el minuto). Viven en el teléfono: funcionan sin señal y sin servidor. Se guardan los
 * eventos (no los boletos) para reprogramar al reiniciar el teléfono sin abrir la app.
 */
object Recordatorios {
    const val CANAL = "recordatorios"
    private const val PREFS = "recordatorios"
    private const val K_EVENTOS = "eventos"
    private const val K_ACTIVOS = "activos"
    private const val K_PROGRAMADOS = "programados"

    private fun prefs(ctx: Context) = ctx.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    /** Encendidos por omisión: son el aviso que más ayuda a no perderse el evento. */
    fun activos(ctx: Context): Boolean = prefs(ctx).getBoolean(K_ACTIVOS, true)

    fun fijarActivos(ctx: Context, activos: Boolean) {
        prefs(ctx).edit().putBoolean(K_ACTIVOS, activos).apply()
        sincronizar(ctx)
    }

    /** ¿Puede la app avisar? En Android 13 o más pide el permiso de notificaciones; antes basta con que no estén apagadas. */
    fun puedeAvisar(ctx: Context): Boolean {
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) return false
        return NotificationManagerCompat.from(ctx).areNotificationsEnabled()
    }

    /** Se llama cada vez que la cartera cambia: guarda los eventos por recordar y deja las alarmas al día. */
    fun actualizarEventos(ctx: Context, eventos: List<EventoRecordable>) {
        prefs(ctx).edit().putString(K_EVENTOS, eventosAJson(eventos)).apply()
        sincronizar(ctx)
    }

    /** Quita las alarmas que ya había y programa las que tocan con los eventos guardados (si están encendidos). */
    fun sincronizar(ctx: Context, ahora: Long = System.currentTimeMillis()) {
        val app = ctx.applicationContext
        val alarmas = app.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        val p = prefs(app)
        // 1) fuera las anteriores (por su código; se guardaron al programarlas).
        p.getString(K_PROGRAMADOS, "")?.split(',')?.mapNotNull { it.toIntOrNull() }?.forEach { codigo ->
            alarmas.cancel(intentDe(app, codigo, null))
        }
        p.edit().putString(K_PROGRAMADOS, "").apply()
        if (!activos(app)) return
        // 2) las de ahora.
        val plan = planDeRecordatorios(eventosDeJson(p.getString(K_EVENTOS, null)), ahora)
        val codigos = mutableListOf<Int>()
        for (r in plan) {
            val pi = intentDe(app, r.codigo, r)
            runCatching { alarmas.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, r.cuandoMs, pi) }
                .onSuccess { codigos += r.codigo }
        }
        p.edit().putString(K_PROGRAMADOS, codigos.joinToString(",")).apply()
    }

    private fun intentDe(ctx: Context, codigo: Int, r: Recordatorio?): PendingIntent {
        val i = Intent(ctx, RecordatorioReceiver::class.java).setAction("mx.boletera.mobile.RECORDATORIO.$codigo")
        if (r != null) {
            i.putExtra("evento", r.evento.titulo)
            i.putExtra("recinto", r.evento.recinto)
            i.putExtra("zona", r.evento.zona)
            i.putExtra("inicio", r.evento.inicioMs)
            i.putExtra("tipo", r.tipo.clave)
            i.putExtra("cuando", r.cuandoMs)
        }
        return PendingIntent.getBroadcast(ctx, codigo, i, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    internal fun asegurarCanal(ctx: Context) {
        if (Build.VERSION.SDK_INT < 26) return
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (nm.getNotificationChannel(CANAL) != null) return
        nm.createNotificationChannel(
            NotificationChannel(CANAL, "Recordatorios de mis eventos", NotificationManager.IMPORTANCE_DEFAULT).apply {
                description = "Un día antes y dos horas antes de cada evento del que tienes boleto."
            },
        )
    }
}

/** Suena la alarma: arma y muestra el aviso. Al tocarlo abre la app. */
class RecordatorioReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        if (!Recordatorios.activos(ctx) || !Recordatorios.puedeAvisar(ctx)) return
        val inicio = intent.getLongExtra("inicio", 0L)
        val titulo = intent.getStringExtra("evento") ?: return
        val tipo = TipoDeRecordatorio.entries.firstOrNull { it.clave == intent.getIntExtra("tipo", 0) } ?: return
        // Si el aviso llega muy tarde (el teléfono estaba apagado), ya no sirve decir «en 2 horas».
        val cuando = intent.getLongExtra("cuando", 0L)
        if (cuando > 0 && System.currentTimeMillis() - cuando > 3 * 60 * 60_000L) return
        if (inicio in 1..System.currentTimeMillis()) return
        val recinto = intent.getStringExtra("recinto")
        val zona = intent.getStringExtra("zona")
        val r = Recordatorio(EventoRecordable("", titulo, inicio, recinto, zona), tipo, cuando)
        val (t, cuerpo) = textoDeRecordatorio(r, horaDelAviso(inicio, zona))
        Recordatorios.asegurarCanal(ctx)
        val abrir = PendingIntent.getActivity(
            ctx, 0, Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val n = NotificationCompat.Builder(ctx, Recordatorios.CANAL)
            .setSmallIcon(R.drawable.ic_stat_boleto)
            .setContentTitle(t)
            .setContentText(cuerpo)
            .setStyle(NotificationCompat.BigTextStyle().bigText(cuerpo))
            .setContentIntent(abrir)
            .setAutoCancel(true)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .build()
        runCatching { NotificationManagerCompat.from(ctx).notify(intent.action.hashCode(), n) }
    }
}

/** El teléfono se reinició: las alarmas se pierden, así que se programan otra vez con los eventos guardados. */
class ArranqueReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_BOOT_COMPLETED) Recordatorios.sincronizar(ctx)
    }
}
