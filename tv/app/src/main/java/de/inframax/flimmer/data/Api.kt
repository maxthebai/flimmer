package de.inframax.flimmer.data

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.KSerializer
import kotlinx.serialization.builtins.serializer
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.serializer
import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.HttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.net.URLEncoder
import java.util.concurrent.TimeUnit

class ApiException(val code: Int, message: String) : IOException(message)

/** Persists the Flimmer session cookie so you only log in once. */
class PrefsCookieJar(context: Context) : CookieJar {
    private val prefs = context.getSharedPreferences("flimmer_cookies", Context.MODE_PRIVATE)

    override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {
        val e = prefs.edit()
        for (c in cookies) e.putString("${url.host}|${c.name}", c.toString())
        e.apply()
    }

    override fun loadForRequest(url: HttpUrl): List<Cookie> =
        prefs.all.filterKeys { it.startsWith("${url.host}|") }
            .mapNotNull { (_, v) -> (v as? String)?.let { Cookie.parse(url, it) } }
            .filter { it.expiresAt > System.currentTimeMillis() }

    fun clear() = prefs.edit().clear().apply()
}

/**
 * Small client for the Flimmer server API. Responses are kept in a short-lived in-memory
 * cache so going back to a screen is instant.
 */
class Api(context: Context) {
    val json = Json { ignoreUnknownKeys = true; isLenient = true; coerceInputValues = true; explicitNulls = false }
    val cookies = PrefsCookieJar(context)
    val http: OkHttpClient = OkHttpClient.Builder()
        .cookieJar(cookies)
        .connectTimeout(8, TimeUnit.SECONDS)
        .readTimeout(90, TimeUnit.SECONDS)
        .build()

    @Volatile var baseUrl: String = ""

    private data class Cached(val at: Long, val body: String)
    private val cache = object : LinkedHashMap<String, Cached>(64, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, Cached>?) = size > 80
    }

    fun abs(url: String?): String? = when {
        url.isNullOrBlank() -> null
        url.startsWith("http://") || url.startsWith("https://") -> url
        else -> baseUrl + (if (url.startsWith("/")) url else "/$url")
    }

    private suspend fun raw(method: String, path: String, body: String? = null, cacheMs: Long = 0): String = withContext(Dispatchers.IO) {
        val key = "$method $path"
        if (method == "GET" && cacheMs > 0) synchronized(cache) {
            cache[key]?.let { if (System.currentTimeMillis() - it.at < cacheMs) return@withContext it.body }
        }
        val req = Request.Builder().url(baseUrl + path)
            .method(method, body?.toRequestBody("application/json".toMediaType()) ?: if (method == "GET") null else "{}".toRequestBody("application/json".toMediaType()))
            .build()
        http.newCall(req).execute().use { res ->
            val text = res.body?.string().orEmpty()
            if (!res.isSuccessful) {
                val msg = runCatching { json.parseToJsonElement(text).let { (it as? kotlinx.serialization.json.JsonObject)?.get("error")?.toString()?.trim('"') } }.getOrNull()
                throw ApiException(res.code, msg ?: "HTTP ${res.code}")
            }
            if (method == "GET" && cacheMs > 0) synchronized(cache) { cache[key] = Cached(System.currentTimeMillis(), text) }
            text
        }
    }

    suspend fun <T> get(path: String, ser: KSerializer<T>, cacheMs: Long = 0): T = json.decodeFromString(ser, raw("GET", path, cacheMs = cacheMs))
    suspend inline fun <reified T> get(path: String, cacheMs: Long = 0): T = get(path, serializer<T>(), cacheMs)

    suspend fun post(path: String, body: JsonElement = JsonNull): String = raw("POST", path, if (body is JsonNull) "{}" else body.toString())
    suspend fun delete(path: String): String = raw("DELETE", path)

    fun invalidate(prefix: String = "") = synchronized(cache) {
        if (prefix.isEmpty()) cache.clear() else cache.keys.removeAll { it.startsWith("GET $prefix") }
    }

    // ---------- endpoints ----------
    suspend fun health(url: String): Boolean = withContext(Dispatchers.IO) {
        runCatching {
            http.newCall(Request.Builder().url("$url/api/health").build()).execute().use { it.isSuccessful }
        }.getOrDefault(false)
    }

    suspend fun authStatus(): AuthStatus = get("/api/auth/status")
    suspend fun login(password: String) {
        post("/api/auth/login", json.parseToJsonElement("""{"password":${json.encodeToString(String.serializer(), password)}}"""))
    }

    suspend fun discover(): Discover = get("/api/discover", cacheMs = 30_000)
    suspend fun row(id: String, page: Int = 0): Row = get("/api/rows/$id?page=$page", cacheMs = 10 * 60_000)
    suspend fun browse(kind: String, sort: String, page: Int): Page = get("/api/browse/$kind?sort=$sort&page=$page", cacheMs = 10 * 60_000)
    suspend fun search(q: String): SearchResult = get("/api/search?q=${enc(q)}", cacheMs = 5 * 60_000)
    suspend fun title(key: String, fresh: Boolean = false): Detail = get("/api/title/$key", cacheMs = if (fresh) 0 else 60_000)
    suspend fun library(type: String, start: Int): Page = get("/api/library?type=$type&start=$start", cacheMs = 30_000)
    suspend fun live(): List<LiveChannel> = get("/api/live", cacheMs = 10 * 60_000)
    suspend fun downloads(): List<DownloadItem> = get("/api/downloads")
    suspend fun play(src: String): PlayInfo {
        val kind = src.substringBefore(':')
        val id = src.substringAfter(':')
        val ep = when (kind) { "jf" -> "jf"; "live" -> "live"; else -> "mvw" }
        return get("/api/play/$ep/${enc(id)}")
    }

    suspend fun download(mvwId: String, seriesKey: String? = null) {
        val sk = seriesKey?.let { ",\"seriesKey\":\"$it\"" } ?: ""
        post("/api/downloads", json.parseToJsonElement("""{"mvwId":${json.encodeToString(String.serializer(), mvwId)}$sk}"""))
        invalidate("/api/title")
    }

    suspend fun downloadSeason(key: String, season: Int) {
        post("/api/downloads/series", json.parseToJsonElement("""{"key":"$key","season":$season}"""))
    }

    suspend fun subscription(key: String): Boolean = raw("GET", "/api/subscriptions/$key").trim().let { it != "null" && it.isNotEmpty() }
    suspend fun subscribe(key: String, title: String, poster: String?) {
        val p = poster?.let { ",\"poster\":${json.encodeToString(String.serializer(), it)}" } ?: ""
        post("/api/subscriptions", json.parseToJsonElement("""{"key":"$key","title":${json.encodeToString(String.serializer(), title)}$p}"""))
    }
    suspend fun unsubscribe(key: String) { delete("/api/subscriptions/$key") }

    suspend fun saveProgress(body: String) = runCatching { raw("POST", "/api/progress", body) }

    private fun enc(s: String) = URLEncoder.encode(s, "UTF-8").replace("+", "%20")
}

