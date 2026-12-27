package com.rosterx.util

import android.content.ComponentName
import android.content.Context
import android.content.pm.PackageManager
import android.util.Log
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

/**
 * Syncs the app's launcher icon alias with `GET /api/app-config` `active_theme`.
 * Supports: "default", "pongal", "sankranti", "ramzan", "bakrid", "onam", "christmas", "diwali", and "new_year".
 */
object DynamicIconManager {
    private const val TAG = "DynamicIconManager"
    private const val PREFS_NAME = "rosterx_dynamic_icon"
    private const val KEY_ACTIVE_THEME = "active_theme"

    private val THEME_ALIASES = mapOf(
        "default" to "com.rosterx.LauncherDefault",
        "pongal" to "com.rosterx.LauncherPongal",
        "sankranti" to "com.rosterx.LauncherPongal",
        "ramzan" to "com.rosterx.LauncherRamzan",
        "bakrid" to "com.rosterx.LauncherBakrid",
        "onam" to "com.rosterx.LauncherOnam",
        "christmas" to "com.rosterx.LauncherChristmas",
        "diwali" to "com.rosterx.LauncherDiwali",
        "new_year" to "com.rosterx.LauncherNewYear"
    )

    private fun readBaseUrl(context: Context): String {
        return try {
            val raw = context.assets.open("server_url.txt").bufferedReader().use { it.readText() }.trim()
            if (raw.startsWith("http")) raw.trimEnd('/') else "https://api.rosterx.online"
        } catch (_: Exception) {
            "https://api.rosterx.online"
        }
    }

    fun syncFromServerAsync(context: Context) {
        val appContext = context.applicationContext
        thread(name = "RosterXDynamicIconSync", isDaemon = true) {
            var conn: HttpURLConnection? = null
            try {
                val baseUrl = readBaseUrl(appContext)
                val url = URL("$baseUrl/api/app-config")
                conn = (url.openConnection() as HttpURLConnection).apply {
                    requestMethod = "GET"
                    connectTimeout = 6000
                    readTimeout = 6000
                    setRequestProperty("Accept", "application/json")
                    useCaches = false
                }
                if (conn.responseCode in 200..299) {
                    val body = BufferedReader(InputStreamReader(conn.inputStream)).use { it.readText() }
                    val theme = JSONObject(body).optString("active_theme", "default").trim().lowercase()
                    applyTheme(appContext, theme)
                }
            } catch (e: Throwable) {
                Log.w(TAG, "Failed to sync festive icon theme: ${e.javaClass.simpleName}")
            } finally {
                try { conn?.disconnect() } catch (_: Exception) {}
            }
        }
    }

    fun applyTheme(context: Context, requestedTheme: String) {
        val targetTheme = if (THEME_ALIASES.containsKey(requestedTheme)) requestedTheme else "default"
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val currentTheme = prefs.getString(KEY_ACTIVE_THEME, "default") ?: "default"
        if (currentTheme == targetTheme) return

        val pm = context.packageManager
        val pkg = context.packageName
        try {
            // Enable the target alias first so there is never a moment with zero launcher icons
            val targetAlias = THEME_ALIASES.getValue(targetTheme)
            pm.setComponentEnabledSetting(
                ComponentName(pkg, targetAlias),
                PackageManager.COMPONENT_ENABLED_STATE_ENABLED,
                PackageManager.DONT_KILL_APP
            )
            THEME_ALIASES.values.distinct().forEach { aliasClass ->
                if (aliasClass != targetAlias) {
                    pm.setComponentEnabledSetting(
                        ComponentName(pkg, aliasClass),
                        PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
                        PackageManager.DONT_KILL_APP
                    )
                }
            }
            prefs.edit().putString(KEY_ACTIVE_THEME, targetTheme).apply()
            Log.i(TAG, "Switched launcher icon theme: $currentTheme -> $targetTheme")
        } catch (e: Throwable) {
            Log.e(TAG, "Failed to switch launcher icon alias to $targetTheme", e)
        }
    }
}
