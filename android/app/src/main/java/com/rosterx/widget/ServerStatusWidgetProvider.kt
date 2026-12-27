package com.rosterx.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.util.Log
import android.widget.RemoteViews
import androidx.work.Data
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import com.rosterx.R
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.SocketTimeoutException
import java.net.URL
import java.net.UnknownHostException
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import javax.net.ssl.SSLException

/**
 * RosterX — Native Server Status Home Screen Widget
 *
 * Minimal graphic telemetry card featuring an enlarged, faded RosterX watermark logo,
 * live status pill (ONLINE / CHECKING / NO NET / TIMEOUT / DNS ERR / SSL ERR / HTTP / OFFLINE),
 * roundtrip latency, version, host, and 12-hour IST last-checked timestamp — powered directly
 * by GET /api/server-info?light=1 via WorkManager with retry and failure hysteresis.
 */
class ServerStatusWidgetProvider : AppWidgetProvider() {

    companion object {
        const val ACTION_REFRESH = "com.rosterx.ACTION_REFRESH_SERVER_STATUS_WIDGET"
        private const val TAG = "ServerStatusWidget"
        private const val UNIQUE_WORK_NAME = "rosterx_server_status_widget_refresh"
        private const val INPUT_IS_MANUAL = "is_manual"

        private const val PREFS_NAME = "rosterx_server_status_widget"
        private const val KEY_ONLINE = "is_online"
        private const val KEY_STATUS_LABEL = "status_label"
        private const val KEY_VERSION = "version"
        private const val KEY_LATENCY = "latency_text"
        private const val KEY_DATABASE = "database"
        private const val KEY_UPTIME = "uptime_text"
        private const val KEY_CHECKED_AT = "checked_at_ms"
        private const val KEY_CONSECUTIVE_FAILURES = "consecutive_failures"

        private const val CONNECT_TIMEOUT_MS = 8000
        private const val READ_TIMEOUT_MS = 10000
        private const val MAX_ATTEMPTS = 2
        private const val RETRY_DELAY_MS = 1000L
        private const val FAILURES_BEFORE_OFFLINE = 2

        private fun readBaseUrl(context: Context): String {
            return try {
                val raw = context.assets.open("server_url.txt").bufferedReader().use { it.readText() }.trim()
                if (raw.startsWith("http")) raw.trimEnd('/') else "https://api.rosterx.online"
            } catch (_: Exception) {
                "https://api.rosterx.online"
            }
        }

        private fun hasActiveInternet(context: Context): Boolean {
            return try {
                val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
                    ?: return false
                val network = cm.activeNetwork ?: return false
                val caps = cm.getNetworkCapabilities(network) ?: return false
                caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
                    caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
            } catch (_: Exception) {
                false
            }
        }

        private fun formatCheckedTimeIst(epochMs: Long): String {
            if (epochMs <= 0L) return "Tap to check"
            val fmt = SimpleDateFormat("h:mm a", Locale.US).apply {
                timeZone = TimeZone.getTimeZone("Asia/Kolkata")
            }
            return fmt.format(Date(epochMs))
        }

        private fun classifyError(error: Throwable): String {
            return when (error) {
                is SocketTimeoutException -> "TIMEOUT"
                is UnknownHostException -> "DNS ERR"
                is SSLException -> "SSL ERR"
                else -> "OFFLINE"
            }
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
            val uptimeText = prefs.getString(KEY_UPTIME, "") ?: ""
            val checkedAt = prefs.getLong(KEY_CHECKED_AT, 0L)

            val views = RemoteViews(context.packageName, R.layout.widget_server_status)

            // Card artwork & status pill (never freeze UI on CHECKING if we have a cached status!)
            when {
                isOnline -> {
                    views.setImageViewResource(R.id.server_widget_bg_art, R.drawable.bg_server_widget_art)
                    views.setTextViewText(R.id.server_widget_status_pill, "• ONLINE")
                    views.setTextColor(R.id.server_widget_status_pill, Color.parseColor("#059669"))
                    views.setInt(R.id.server_widget_status_pill, "setBackgroundResource", R.drawable.bg_server_status_online)
                }
                isChecking && checkedAt == 0L -> {
                    views.setImageViewResource(R.id.server_widget_bg_art, R.drawable.bg_server_widget_art)
                    views.setTextViewText(R.id.server_widget_status_pill, "• CHECKING")
                    views.setTextColor(R.id.server_widget_status_pill, Color.parseColor("#174EAC"))
                    views.setInt(R.id.server_widget_status_pill, "setBackgroundResource", R.drawable.bg_server_status_checking)
                }
                else -> {
                    views.setImageViewResource(R.id.server_widget_bg_art, R.drawable.bg_server_widget_art)
                    views.setTextViewText(R.id.server_widget_status_pill, "• $cachedStatus")
                    views.setTextColor(R.id.server_widget_status_pill, Color.parseColor("#DC2626"))
                    views.setInt(R.id.server_widget_status_pill, "setBackgroundResource", R.drawable.bg_server_status_offline)
                }
            }

            views.setTextViewText(R.id.server_widget_uptime, if (isOnline && uptimeText.isNotBlank()) "· $uptimeText" else "")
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
            val footerText = if (isChecking) "· Checking..." else "· $timeLabel"
            views.setTextViewText(R.id.server_widget_footer, footerText)

            // Tap anywhere on the widget to trigger an instant manual refresh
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
            views.setOnClickPendingIntent(R.id.server_widget_logo_left, refreshPi)
            views.setOnClickPendingIntent(R.id.server_widget_root, refreshPi)

            appWidgetManager.updateAppWidget(appWidgetId, views)
        }

        private fun renderAll(context: Context, isChecking: Boolean) {
            val manager = AppWidgetManager.getInstance(context)
            val component = ComponentName(context, ServerStatusWidgetProvider::class.java)
            val ids = manager.getAppWidgetIds(component)
            ids.forEach { renderFromCache(context, manager, it, isChecking = isChecking) }
        }

        fun enqueueRefresh(context: Context, isManual: Boolean) {
            val appContext = context.applicationContext
            val manager = AppWidgetManager.getInstance(appContext)
            val component = ComponentName(appContext, ServerStatusWidgetProvider::class.java)
            if (manager.getAppWidgetIds(component).isEmpty()) return

            renderAll(appContext, isChecking = true)

            val request = OneTimeWorkRequestBuilder<ServerStatusRefreshWorker>()
                .setInputData(Data.Builder().putBoolean(INPUT_IS_MANUAL, isManual).build())
                .build()
            WorkManager.getInstance(appContext).enqueueUniqueWork(
                UNIQUE_WORK_NAME,
                if (isManual) ExistingWorkPolicy.REPLACE else ExistingWorkPolicy.KEEP,
                request
            )
        }

        private fun recordFailure(
            prefs: android.content.SharedPreferences,
            statusLabel: String,
            isManual: Boolean
        ) {
            val wasOnline = prefs.getBoolean(KEY_ONLINE, false)
            val nextFailures = prefs.getInt(KEY_CONSECUTIVE_FAILURES, 0) + 1
            val shouldFlipOffline = !wasOnline || nextFailures >= FAILURES_BEFORE_OFFLINE

            val editor = prefs.edit().putInt(KEY_CONSECUTIVE_FAILURES, nextFailures)
            if (shouldFlipOffline) {
                editor
                    .putBoolean(KEY_ONLINE, false)
                    .putString(KEY_STATUS_LABEL, statusLabel)
                    .putString(KEY_LATENCY, "Retry")
                    .putLong(KEY_CHECKED_AT, System.currentTimeMillis())
            } else if (isManual) {
                // Keep ONLINE status on first single blip (hysteresis), still update checked time
                editor.putLong(KEY_CHECKED_AT, System.currentTimeMillis())
            }
            editor.apply()
        }

        internal fun performRefresh(appContext: Context, isManual: Boolean) {
            val manager = AppWidgetManager.getInstance(appContext)
            val component = ComponentName(appContext, ServerStatusWidgetProvider::class.java)
            if (manager.getAppWidgetIds(component).isEmpty()) return

            val prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            try {
                // Check active validated network first so boot/Doze/Wi-Fi switches don't falsely report OFFLINE
                if (!hasActiveInternet(appContext)) {
                    Log.w(TAG, "No active validated network (manual=$isManual)")
                    val wasOnline = prefs.getBoolean(KEY_ONLINE, false)
                    if (!wasOnline || isManual) {
                        prefs.edit()
                            .putBoolean(KEY_ONLINE, false)
                            .putString(KEY_STATUS_LABEL, "NO NET")
                            .putString(KEY_LATENCY, "Retry")
                            .putLong(KEY_CHECKED_AT, System.currentTimeMillis())
                            .apply()
                    }
                    return
                }

                val baseUrl = readBaseUrl(appContext)
                var lastFailureLabel = "OFFLINE"

                for (attempt in 1..MAX_ATTEMPTS) {
                    var conn: HttpURLConnection? = null
                    try {
                        val startMs = System.currentTimeMillis()
                        val url = URL("$baseUrl/api/server-info?light=1")
                        conn = (url.openConnection() as HttpURLConnection).apply {
                            requestMethod = "GET"
                            connectTimeout = CONNECT_TIMEOUT_MS
                            readTimeout = READ_TIMEOUT_MS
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
                                    d > 0L -> "${d}d ${h} hr"
                                    h > 0L -> "${h} hr ${m} min"
                                    else -> "${m} min"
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
                                .putInt(KEY_CONSECUTIVE_FAILURES, 0)
                                .putLong(KEY_CHECKED_AT, System.currentTimeMillis())
                                .apply()
                            return
                        } else {
                            lastFailureLabel = "HTTP $code"
                            Log.w(TAG, "Attempt $attempt/$MAX_ATTEMPTS returned HTTP $code")
                            // Don't retry client errors (4xx); retry transient server errors (5xx)
                            if (code in 400..499) break
                        }
                    } catch (e: Throwable) {
                        lastFailureLabel = classifyError(e)
                        Log.w(TAG, "Attempt $attempt/$MAX_ATTEMPTS failed: ${e.javaClass.simpleName} -> $lastFailureLabel")
                    } finally {
                        try { conn?.disconnect() } catch (_: Exception) {}
                    }

                    if (attempt < MAX_ATTEMPTS) {
                        try { Thread.sleep(RETRY_DELAY_MS) } catch (_: InterruptedException) { break }
                    }
                }

                recordFailure(prefs, lastFailureLabel, isManual)
            } finally {
                try {
                    renderAll(appContext, isChecking = false)
                } catch (_: Exception) {}
            }
        }
    }

    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        enqueueRefresh(context, isManual = false)
    }

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        when (intent.action) {
            ACTION_REFRESH -> enqueueRefresh(context, isManual = true)
            Intent.ACTION_BOOT_COMPLETED -> enqueueRefresh(context, isManual = false)
        }
    }
}

class ServerStatusRefreshWorker(
    appContext: Context,
    params: WorkerParameters
) : Worker(appContext, params) {
    override fun doWork(): Result {
        val isManual = inputData.getBoolean("is_manual", false)
        ServerStatusWidgetProvider.performRefresh(applicationContext, isManual)
        return Result.success()
    }
}

