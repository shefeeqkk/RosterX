package com.rosterx.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.RemoteViews
import com.rosterx.R
import java.net.URLEncoder
import java.util.Calendar
import java.util.TimeZone

/**
 * RosterX — Native WhatsApp Shift Check-in Home Screen Widget (2x1)
 *
 * Replaces external Tasker profiles cleanly:
 * - Auto-detects the current recommended shift window in IST (Asia/Kolkata):
 *     06:00–07:59 -> First Shift
 *     08:00–08:59 -> First General Shift
 *     09:00–10:14 -> General Shift
 *     10:15–12:14 -> Second General Shift
 *     12:15–19:59 -> Second Shift
 *     20:00–05:59 -> Night Shift
 * - Reads the signed-in user's name dynamically from RosterX's cached widget/session prefs
 *   (zero hardcoded personal data).
 * - Tapping the button opens WhatsApp pre-filled with:
 *     *Name: <User Name>*
 *     *<Shift Name>*
 *   ready to send directly to the team WhatsApp group.
 */
class ShiftCheckInWidgetProvider : AppWidgetProvider() {

    companion object {
        const val ACTION_CHECK_IN = "com.rosterx.ACTION_WHATSAPP_SHIFT_CHECKIN"
        const val ACTION_REFRESH = "com.rosterx.ACTION_REFRESH_CHECKIN_WIDGET"

        private const val WIDGET_PREFS = "rosterx_widget_cache"
        private const val KEY_ENGINEER_NAME = "key_engineer_name"
        private const val SESSION_PREFS = "rosterx_user_session"

        fun detectRecommendedShift(): String {
            val cal = Calendar.getInstance(TimeZone.getTimeZone("Asia/Kolkata"))
            val mins = cal.get(Calendar.HOUR_OF_DAY) * 60 + cal.get(Calendar.MINUTE)
            return when {
                mins in 360 until 480 -> "First Shift"          // 06:00 - 07:59 (7:30 AM)
                mins in 480 until 540 -> "First General Shift"  // 08:00 - 08:59 (8:30 AM)
                mins in 540 until 615 -> "General Shift"        // 09:00 - 10:14 (9:30 AM)
                mins in 615 until 735 -> "Second General Shift" // 10:15 - 12:14 (11:00 AM)
                mins in 735 until 1200 -> "Second Shift"        // 12:15 - 19:59 (1:00 PM)
                else -> "Night Shift"                           // 20:00 - 05:59 (9:00 PM)
            }
        }

        private fun resolveUserName(context: Context): String {
            val wPrefs = context.getSharedPreferences(WIDGET_PREFS, Context.MODE_PRIVATE)
            val fromWidget = wPrefs.getString(KEY_ENGINEER_NAME, null)?.trim()
            if (!fromWidget.isNullOrBlank() && !fromWidget.equals("Signed Out", ignoreCase = true)) {
                return fromWidget
            }
            val sPrefs = context.getSharedPreferences(SESSION_PREFS, Context.MODE_PRIVATE)
            val userJson = sPrefs.getString("saved_user", null)
            if (!userJson.isNullOrBlank()) {
                try {
                    val obj = org.json.JSONObject(userJson)
                    val full = obj.optString("full_name", "").trim()
                    val short = obj.optString("name", "").trim()
                    val resolved = full.ifBlank { short }
                    if (resolved.isNotBlank()) return resolved
                } catch (_: Exception) {}
            }
            return "Team Member"
        }

        fun updateWidget(context: Context, manager: AppWidgetManager, appWidgetId: Int) {
            val recShift = detectRecommendedShift()
            val views = RemoteViews(context.packageName, R.layout.widget_shift_checkin)
            views.setTextViewText(R.id.checkin_widget_button, "⚡ $recShift")

            // Tapping the button opens WhatsApp with the formatted bold check-in message
            val checkInIntent = Intent(context, ShiftCheckInWidgetProvider::class.java).apply {
                action = ACTION_CHECK_IN
                data = Uri.parse("rosterx://shift_checkin/$appWidgetId")
            }
            val checkInPi = PendingIntent.getBroadcast(
                context,
                appWidgetId + 7000,
                checkInIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            views.setOnClickPendingIntent(R.id.checkin_widget_button, checkInPi)
            views.setOnClickPendingIntent(R.id.checkin_widget_root, checkInPi)

            manager.updateAppWidget(appWidgetId, views)
        }

        fun updateAllWidgets(context: Context) {
            val manager = AppWidgetManager.getInstance(context)
            val component = ComponentName(context, ShiftCheckInWidgetProvider::class.java)
            manager.getAppWidgetIds(component).forEach { id ->
                updateWidget(context, manager, id)
            }
        }

        private fun launchWhatsAppCheckIn(context: Context) {
            val name = resolveUserName(context)
            val shift = detectRecommendedShift()
            val message = "*Name: $name*\n_${shift}_"
            val encoded = URLEncoder.encode(message, "UTF-8")

            val waIntent = Intent(Intent.ACTION_VIEW, Uri.parse("https://api.whatsapp.com/send?text=$encoded")).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            try {
                context.startActivity(waIntent)
            } catch (_: Exception) {
                val shareIntent = Intent(Intent.ACTION_SEND).apply {
                    type = "text/plain"
                    putExtra(Intent.EXTRA_TEXT, message)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                val chooser = Intent.createChooser(shareIntent, "Send Shift Check-in").apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                try {
                    context.startActivity(chooser)
                } catch (_: Exception) {
                }
            }
        }
    }

    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        appWidgetIds.forEach { updateWidget(context, appWidgetManager, it) }
    }

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        when (intent.action) {
            ACTION_CHECK_IN -> {
                updateAllWidgets(context)
                launchWhatsAppCheckIn(context)
            }
            ACTION_REFRESH,
            Intent.ACTION_BOOT_COMPLETED,
            Intent.ACTION_TIME_CHANGED,
            Intent.ACTION_TIMEZONE_CHANGED -> {
                updateAllWidgets(context)
            }
        }
    }
}
