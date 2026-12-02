package de.inframax.flimmer

import android.app.Application
import android.content.Context
import coil.ImageLoader
import coil.ImageLoaderFactory
import coil.disk.DiskCache
import coil.memory.MemoryCache
import de.inframax.flimmer.data.Api

class FlimmerApp : Application(), ImageLoaderFactory {
    lateinit var api: Api
        private set

    override fun onCreate() {
        super.onCreate()
        api = Api(this)
        Prefs.serverUrl(this)?.let { api.baseUrl = it }
    }

    /** Images (incl. Jellyfin posters behind the session cookie) go through the API client. */
    override fun newImageLoader(): ImageLoader = ImageLoader.Builder(this)
        .okHttpClient(api.http)
        .memoryCache { MemoryCache.Builder(this).maxSizePercent(0.2).build() }
        .diskCache { DiskCache.Builder().directory(cacheDir.resolve("images")).maxSizeBytes(150L * 1024 * 1024).build() }
        .crossfade(180)
        .respectCacheHeaders(false)
        .build()
}

val Context.flimmer: FlimmerApp get() = applicationContext as FlimmerApp

object Prefs {
    private const val FILE = "flimmer"
    const val DEFAULT_URL = "http://192.168.10.222:8080"

    fun serverUrl(ctx: Context): String? = ctx.getSharedPreferences(FILE, Context.MODE_PRIVATE).getString("server_url", null)

    fun setServerUrl(ctx: Context, url: String?) {
        ctx.getSharedPreferences(FILE, Context.MODE_PRIVATE).edit().putString("server_url", url).apply()
    }

    fun quality(ctx: Context): String = ctx.getSharedPreferences(FILE, Context.MODE_PRIVATE).getString("quality", "hd") ?: "hd"
    fun setQuality(ctx: Context, q: String) = ctx.getSharedPreferences(FILE, Context.MODE_PRIVATE).edit().putString("quality", q).apply()

    /** "192.168.10.222" -> "http://192.168.10.222:8080" */
    fun normalize(input: String): String {
        var u = input.trim().trimEnd('/')
        if (!u.startsWith("http://") && !u.startsWith("https://")) u = "http://$u"
        val host = u.substringAfter("://")
        if (!host.contains(":") && u.startsWith("http://")) u = "$u:8080"
        return u
    }
}
