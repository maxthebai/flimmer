package de.inframax.flimmer

import android.content.Context

object Prefs {
    private const val FILE = "flimmer"
    private const val KEY_URL = "server_url"
    const val DEFAULT_URL = "http://192.168.10.222:8080"

    fun serverUrl(ctx: Context): String? =
        ctx.getSharedPreferences(FILE, Context.MODE_PRIVATE).getString(KEY_URL, null)

    fun setServerUrl(ctx: Context, url: String) {
        ctx.getSharedPreferences(FILE, Context.MODE_PRIVATE).edit().putString(KEY_URL, url).apply()
    }

    /** "192.168.10.222" -> "http://192.168.10.222:8080" */
    fun normalize(input: String): String {
        var u = input.trim().trimEnd('/')
        if (!u.startsWith("http://") && !u.startsWith("https://")) u = "http://$u"
        val hostPart = u.substringAfter("://")
        if (!hostPart.contains(":") && !u.startsWith("https://")) u = "$u:8080"
        return u
    }
}
