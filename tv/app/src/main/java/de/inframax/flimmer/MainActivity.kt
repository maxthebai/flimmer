package de.inframax.flimmer

import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.*
import android.widget.FrameLayout

/**
 * Flimmer für Fire TV / Android TV: zeigt die Flimmer-Web-App im TV-Modus
 * (große Fokusrahmen, D-Pad-Navigation, Player mit Fernbedienungs-Tasten).
 */
class MainActivity : Activity() {

    private lateinit var web: WebView
    private lateinit var root: FrameLayout
    private var customView: View? = null
    private var customCallback: WebChromeClient.CustomViewCallback? = null
    private var server: String = ""
    private var chrome: WebChromeClient? = null

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val saved = Prefs.serverUrl(this)
        if (saved == null) {
            startActivity(Intent(this, SetupActivity::class.java))
            finish()
            return
        }
        server = saved

        root = FrameLayout(this).apply { setBackgroundColor(Color.parseColor("#111827")) }
        web = WebView(this).apply {
            setBackgroundColor(Color.parseColor("#111827"))
            isFocusable = true
            isFocusableInTouchMode = true
        }
        root.addView(web, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        setContentView(root)

        with(web.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            mediaPlaybackRequiresUserGesture = false
            useWideViewPort = true
            loadWithOverviewMode = true
            mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
            cacheMode = WebSettings.LOAD_DEFAULT
            userAgentString = "$userAgentString FlimmerTV/${BuildConfigCompat.version(this@MainActivity)}"
            setSupportZoom(false)
        }
        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true)
        web.addJavascriptInterface(Bridge(), "FlimmerTV")

        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val url = request.url.toString()
                // stay inside Flimmer; external links (Mediathek/Bücherei) are not usable on a TV
                return !url.startsWith(server)
            }

            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (request.isForMainFrame) showOffline()
            }
        }
        chrome = object : WebChromeClient() {
            override fun onShowCustomView(view: View, callback: CustomViewCallback) {
                customView = view
                customCallback = callback
                root.addView(view, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
                web.visibility = View.GONE
            }

            override fun onHideCustomView() {
                customView?.let { root.removeView(it) }
                customView = null
                web.visibility = View.VISIBLE
                customCallback?.onCustomViewHidden()
            }

            override fun getDefaultVideoPoster() = android.graphics.Bitmap.createBitmap(1, 1, android.graphics.Bitmap.Config.ARGB_8888)
        }
        web.webChromeClient = chrome

        if (savedInstanceState != null) web.restoreState(savedInstanceState)
        else web.loadUrl("$server/?tv=1")
        web.requestFocus()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        if (::web.isInitialized) web.saveState(outState)
    }

    private fun showOffline() {
        val html = """
            <html><body style="background:#111827;color:#f3f4f6;font-family:sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;height:100vh;margin:0">
            <h1 style="font-size:48px;margin:0">Flimmer ist nicht erreichbar</h1>
            <p style="font-size:24px;color:#9ca3af">$server</p>
            <p style="font-size:22px;color:#9ca3af">OK = erneut versuchen &nbsp;·&nbsp; Menü-Taste = Server-Adresse ändern</p>
            <button autofocus onclick="location.href='$server/?tv=1'" style="font-size:28px;padding:16px 40px;border-radius:12px;border:4px solid #fff;background:#6366f1;color:#fff">Erneut versuchen</button>
            </body></html>
        """.trimIndent()
        web.loadDataWithBaseURL(null, html, "text/html", "utf-8", null)
    }

    /** Media keys -> web app (player) */
    private fun sendKey(name: String) {
        web.evaluateJavascript("window.dispatchEvent(new CustomEvent('flimmer-key',{detail:'$name'}))", null)
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (event.action == KeyEvent.ACTION_DOWN) {
            when (event.keyCode) {
                KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, KeyEvent.KEYCODE_MEDIA_PLAY, KeyEvent.KEYCODE_MEDIA_PAUSE -> { sendKey("playpause"); return true }
                KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> { sendKey("forward"); return true }
                KeyEvent.KEYCODE_MEDIA_REWIND -> { sendKey("rewind"); return true }
                KeyEvent.KEYCODE_MENU -> { askChangeServer(); return true }
            }
        }
        return super.dispatchKeyEvent(event)
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        when {
            customView != null -> chrome?.onHideCustomView()
            web.canGoBack() -> web.goBack()
            else -> AlertDialog.Builder(this)
                .setTitle("Flimmer beenden?")
                .setPositiveButton("Beenden") { _, _ -> finish() }
                .setNegativeButton("Abbrechen", null)
                .show()
        }
    }

    private fun askChangeServer() {
        AlertDialog.Builder(this)
            .setTitle("Flimmer-Server")
            .setMessage("Verbunden mit $server")
            .setPositiveButton("Adresse ändern") { _, _ -> openSetup() }
            .setNeutralButton("Neu laden") { _, _ -> web.loadUrl("$server/?tv=1") }
            .setNegativeButton("Schließen", null)
            .show()
    }

    private fun openSetup() {
        startActivity(Intent(this, SetupActivity::class.java))
        finish()
    }

    inner class Bridge {
        @JavascriptInterface
        fun changeServer() = runOnUiThread { openSetup() }

        @JavascriptInterface
        fun keepScreenOn(on: Boolean) = runOnUiThread {
            if (on) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }

        @JavascriptInterface
        fun version(): String = BuildConfigCompat.version(this@MainActivity)

        @JavascriptInterface
        fun openExternal(url: String) = runOnUiThread {
            try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) } catch (_: Exception) {}
        }
    }

    override fun onDestroy() {
        if (::web.isInitialized) web.destroy()
        super.onDestroy()
    }
}

object BuildConfigCompat {
    fun version(a: Activity): String = try {
        a.packageManager.getPackageInfo(a.packageName, 0).versionName ?: "1.0"
    } catch (e: Exception) { "1.0" }
}
