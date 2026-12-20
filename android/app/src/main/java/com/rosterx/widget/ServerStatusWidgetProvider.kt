package com.rosterx.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.widget.RemoteViews
import com.rosterx.MainActivity
import com.rosterx.R
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import kotlin.concurrent.thread

/**
 * RosterX — Native Server Status Home Screen Widget
 *
 * Minimal graphic telemetry card featuring an enlarged, faded RosterX watermark logo,
 * live status pill (ONLINE / CHECKING / TIMEOUT), roundtrip latency, version, database name,
 * and 12-hour IST last-checked timestamp — powered directly by GET /api/server-info
 * with zero external tools (Tasker) required.
 */
class ServerStatusWidgetProvider : AppWidgetProvider() {

    companion object {
        const val ACTION_REFRESH = "com.rosterx.ACTION_REFRESH_SERVER_STATUS_WIDGET"
        private const val PREFS_NAME = "rosterx_server_status_widget"
        private const val KEY_ONLINE = "is_online"
        private const val KEY_STATUS_LABEL = "status_label"
        private const val KEY_VERSION = "version"
        private const val KEY_LATENCY = "latency_text"
        private const val KEY_DATABASE = "database"
        private const val KEY_UPTIME = "uptime_text"
        private const val KEY_CHECKED_AT = "checked_at_ms"

        private fun readBaseUrl(context: Context): String {
            return try {
                val raw = context.assets.open("server_url.txt").bufferedReader().use { it.readText() }.trim()
                if (raw.startsWith("http")) raw.trimEnd('/') else "https://api.rosterx.online"
            } catch (_: Exception) {
                "https://api.rosterx.online"
            }
        }

        private fun formatCheckedTimeIst(epochMs: Long): String {
            if (epochMs <= 0L) return "Tap to check"
            val fmt = SimpleDateFormat("h:mm a", Locale.US).apply {
                timeZone = TimeZone.getTimeZone("Asia/Kolkata")
            }
            return fmt.format(Date(epochMs))
        }

        fun renderFromCache(
            context: Context,
            appWidgetManager: AppWidgetManager,
            appWidgetId: Int,
            isChecking: Boolean = false
        ) {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val isOnline = prefs.getBoolean(KEY_ONLINE, false)
            val cachedStatus = prefs.getString(KEY_STATUS_LABEL, "OFFLINE") ?: "OFFLINE"
            val version = prefs.getString(KEY_VERSION, "--") ?: "--"
            val latencyText = prefs.getString(KEY_LATENCY, "--") ?: "--"
            val database = prefs.getString(KEY_DATABASE, "rosterx") ?: "rosterx"
            val uptimeText = prefs.getString(KEY_UPTIME, "") ?: ""
            val checkedAt = prefs.getLong(KEY_CHECKED_AT, 0L)

            val views = RemoteViews(context.packageName, R.layout.widget_server_status)

            // Card background & status pill
            when {
                isChecking -> {
                    views.setInt(R.id.server_widget_root, "setBackgroundResource", R.drawable.bg_server_widget_card)
                    views.setTextViewText(R.id.server_widget_status_pill, "• CHECKING")
                    views.setTextColor(R.id.server_widget_status_pill, Color.parseColor("#174EAC"))
                    views.setInt(R.id.server_widget_status_pill, "setBackgroundResource", R.drawable.bg_server_status_checking)
                }
                isOnline -> {
                    views.setInt(R.id.server_widget_root, "setBackgroundResource", R.drawable.bg_server_widget_card)
                    views.setTextViewText(R.id.server_widget_status_pill, "• ONLINE")
                    views.setTextColor(R.id.server_widget_status_pill, Color.parseColor("#059669"))
                    views.setInt(R.id.server_widget_status_pill, "setBackgroundResource", R.drawable.bg_server_status_online)
                }
                else -> {
                    views.setInt(R.id.server_widget_root, "setBackgroundResource", R.drawable.bg_server_widget_card_offline)
                    views.setTextViewText(R.id.server_widget_status_pill, "• $cachedStatus")
                    views.setTextColor(R.id.server_widget_status_pill, Color.parseColor("#DC2626"))
                    views.setInt(R.id.server_widget_status_pill, "setBackgroundResource", R.drawable.bg_server_status_offline)
                }
            }

            views.setTextViewText(R.id.server_widget_uptime, if (isOnline && uptimeText.isNotBlank()) "Up $uptimeText" else "")
            views.setTextViewText(R.id.server_widget_latency, latencyText)
            views.setTextColor(
                R.id.server_widget_latency,
                if (isOnline || isChecking) Color.parseColor("#0F172A") else Color.parseColor("#DC2626")
            )
            views.setTextViewText(R.id.server_widget_version, if (version.startsWith("v") || version == "--") version else "v$version")

            val host = readBaseUrl(context)
                .removePrefix("https://")
                .removePrefix("http://")
                .substringBefore("/")
            views.setTextViewText(R.id.server_widget_host_db, host)

            val timeLabel = formatCheckedTimeIst(checkedAt)
            val footerText = if (isChecking) "Pinging server..." else "Last checked: $timeLabel"
            views.setTextViewText(R.id.server_widget_footer, footerText)

            // Tap telemetry column / status pill to refresh immediately
            val refreshIntent = Intent(context, ServerStatusWidgetProvider::class.java).apply {
                action = ACTION_REFRESH
                data = Uri.parse("rosterx://server_status_refresh/$appWidgetId")
            }
            val refreshPi = PendingIntent.getBroadcast(
                context,
                appWidgetId + 4000,
                refreshIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            views.setOnClickPendingIntent(R.id.server_widget_status_pill, refreshPi)
            views.setOnClickPendingIntent(R.id.server_widget_content, refreshPi)
            views.setOnClickPendingIntent(R.id.server_widget_root, refreshPi)

            // Tap left-edge RosterX logo to open app
            val openAppIntent = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            }
            val openAppPi = PendingIntent.getActivity(
                context,
                appWidgetId + 5000,
                openAppIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            views.setOnClickPendingIntent(R.id.server_widget_logo_left, openAppPi)

            appWidgetManager.updateAppWidget(appWidgetId, views)
        }

        fun refreshAllWidgets(context: Context, pendingResult: PendingResult? = null) {
            val appContext = context.applicationContext
            val manager = AppWidgetManager.getInstance(appContext)
            val component = ComponentName(appContext, ServerStatusWidgetProvider::class.java)
            val ids = manager.getAppWidgetIds(component)
            if (ids.isEmpty()) {
                pendingResult?.finish()
                return
            }

            ids.forEach { renderFromCache(appContext, manager, it, isChecking = true) }

            thread(name = "RosterXServerWidgetPing") {
                val prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                val baseUrl = readBaseUrl(appContext)
                var conn: HttpURLConnection? = null
                try {
                    val startMs = System.currentTimeMillis()
                    val url = URL("$baseUrl/api/server-info")
                    conn = (url.openConnection() as HttpURLConnection).apply {
                        requestMethod = "GET"
                        connectTimeout = 4500
                        readTimeout = 4500
                        setRequestProperty("Accept", "application/json")
                        useCaches = false
                    }
                    val code = conn.responseCode
                    val elapsedMs = (System.currentTimeMillis() - startMs).coerceAtLeast(1L)
                    if (code in 200..299) {
                        val body = BufferedReader(InputStreamReader(conn.inputStream)).use { it.readText() }
                        val json = JSONObject(body)
                        val version = json.optString("version", "--").ifBlank { "--" }
                        val database = json.optString("database", "rosterx").ifBlank { "rosterx" }
                        val serverLatency = json.optInt("latency_ms", 0)
                        val displayLatency = if (serverLatency > 0) "${serverLatency} ms" else "${elapsedMs} ms"
                        val rawUptimeSec = json.optLong("uptime_seconds", -1L)
                        val uptimeDisplay = if (rawUptimeSec >= 0L) {
                            val d = rawUptimeSec / 86400L
                            val h = (rawUptimeSec % 86400L) / 3600L
                            val m = (rawUptimeSec % 3600L) / 60L
                            when {
                                d > 0L -> "${d}d ${h}h"
                                h > 0L -> "${h}h ${m}m"
                                else -> "${m}m"
                            }
                        } else {
                            json.optString("uptime_formatted", "")
                        }
                        prefs.edit()
                            .putBoolean(KEY_ONLINE, true)
                            .putString(KEY_STATUS_LABEL, "ONLINE")
                            .putString(KEY_VERSION, version)
                            .putString(KEY_LATENCY, displayLatency)
                            .putString(KEY_DATABASE, database)
                            .putString(KEY_UPTIME, uptimeDisplay)
                            .putLong(KEY_CHECKED_AT, System.currentTimeMillis())
                            .apply()
                    } else {
                        prefs.edit()
                            .putBoolean(KEY_ONLINE, false)
                            .putString(KEY_STATUS_LABEL, "HTTP $code")
                            .putString(KEY_LATENCY, "Retry")
                            .putLong(KEY_CHECKED_AT, System.currentTimeMillis())
                            .apply()
                    }
                } catch (_: java.net.SocketTimeoutException) {
                    prefs.edit()
                        .putBoolean(KEY_ONLINE, false)
                        .putString(KEY_STATUS_LABEL, "TIMEOUT")
                        .putString(KEY_LATENCY, "Retry")
                        .putLong(KEY_CHECKED_AT, System.currentTimeMillis())
                        .apply()
                } catch (_: Throwable) {
                    prefs.edit()
                        .putBoolean(KEY_ONLINE, false)
                        .putString(KEY_STATUS_LABEL, "OFFLINE")
                        .putString(KEY_LATENCY, "Retry")
                        .putLong(KEY_CHECKED_AT, System.currentTimeMillis())
                        .apply()
                } finally {
                    try { conn?.disconnect() } catch (_: Exception) {}
                    try {
                        val refreshedIds = manager.getAppWidgetIds(component)
                        refreshedIds.forEach { renderFromCache(appContext, manager, it, isChecking = false) }
                    } catch (_: Exception) {}
                    try { pendingResult?.finish() } catch (_: Exception) {}
                }
            }
        }
    }

    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        val pending = goAsync()
        refreshAllWidgets(context, pending)
    }

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        when (intent.action) {
            ACTION_REFRESH,
            Intent.ACTION_BOOT_COMPLETED -> {
                val pending = goAsync()
                refreshAllWidgets(context, pending)
            }
        }
    }
}
