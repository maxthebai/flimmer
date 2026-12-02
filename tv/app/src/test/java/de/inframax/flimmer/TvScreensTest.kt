package de.inframax.flimmer

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/** Visits every section via the drawer with the remote and saves screenshots. */
@OptIn(ExperimentalTestApi::class)
@RunWith(AndroidJUnit4::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "w960dp-h540dp-land-television-xhdpi")
class TvScreensTest {
    @get:Rule(order = 0) val prefs = object : org.junit.rules.ExternalResource() {
        override fun before() = Prefs.setServerUrl(ApplicationProvider.getApplicationContext<Context>(), System.getProperty("flimmer.server") ?: "http://127.0.0.1:8099")
    }
    @get:Rule(order = 1) val rule = createAndroidComposeRule<MainActivity>()

    private val out = File("build/screens").apply { mkdirs() }

    private fun shot(name: String) {
        rule.mainClock.advanceTimeBy(600); rule.waitForIdle()
        var bmp: Bitmap? = null
        rule.runOnUiThread { val v = rule.activity.window.decorView; bmp = Bitmap.createBitmap(v.width, v.height, Bitmap.Config.ARGB_8888).also { v.draw(android.graphics.Canvas(it)) } }
        File(out, "s-$name.png").outputStream().use { bmp!!.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    private fun press(key: Key, times: Int = 1) = repeat(times) {
        rule.onRoot().performKeyInput { pressKey(key) }; rule.mainClock.advanceTimeBy(450); rule.waitForIdle()
    }

    private fun focused() = rule.onAllNodes(SemanticsMatcher.expectValue(SemanticsProperties.Focused, true)).fetchSemanticsNodes()
        .joinToString { n -> n.config.getOrNull(SemanticsProperties.Text)?.joinToString { it.text } ?: "?" }

    private fun back() { rule.runOnUiThread { rule.activity.onBackPressedDispatcher.onBackPressed() }; rule.mainClock.advanceTimeBy(800); rule.waitForIdle() }

    private fun waitText(vararg t: String) = try {
        rule.waitUntil(30_000) {
            rule.mainClock.advanceTimeBy(200); t.any { rule.onAllNodesWithText(it, substring = true).fetchSemanticsNodes().isNotEmpty() }
        }
    } catch (e: Throwable) {
        println("TREE: " + rule.onRoot().printToString(maxDepth = 12).take(4000)); shot("fail"); throw e
    }

    /** From the content: open the drawer, go to section [index] (0 = Suche) and open it. */
    private var current = 1 // "Start"
    private fun openSection(index: Int, name: String) {
        back() // focus goes to the drawer item of the current section
        if (index > current) press(Key.DirectionDown, index - current) else if (index < current) press(Key.DirectionUp, current - index)
        current = index
        press(Key.DirectionCenter)
        rule.mainClock.advanceTimeBy(2500)
        println("SECTION $name -> focus: ${focused()}")
    }

    @Test
    fun allSections() {
        rule.mainClock.autoAdvance = false
        waitText("Neue Spielfilme", "Serien", "Krimis")
        rule.mainClock.advanceTimeBy(2500)
        openSection(4, "live"); waitText("Das Erste"); rule.mainClock.advanceTimeBy(800); println("live focus: ${focused()}"); shot("live")
        press(Key.DirectionRight); println("live right: ${focused()}")
        openSection(6, "downloads"); shot("downloads")
        openSection(7, "settings"); shot("settings")
        openSection(0, "search"); shot("search")
        openSection(2, "movies"); waitText("Der Fluss ist sein Grab"); rule.mainClock.advanceTimeBy(1500); println("movies: ${focused()}"); shot("movies-new")
        press(Key.DirectionDown); println("movies down: ${focused()}"); shot("movies-new-down")
        press(Key.DirectionUp, 2); println("movies up x2: ${focused()}")
    }

    @Test
    fun player() {
        // play the first movie of the first row directly
        val ctx = ApplicationProvider.getApplicationContext<Context>()
        val api = (ctx as FlimmerApp).api
        val row = kotlinx.coroutines.runBlocking { api.row("spielfilme") }
        val key = row.items.first().key
        val detail = kotlinx.coroutines.runBlocking { api.title(key) }
        val intent = Intent(ctx, de.inframax.flimmer.player.PlayerActivity::class.java)
            .putExtra("src", "mvw:${detail.entry!!.id}").putExtra("key", key).putExtra("title", detail.displayTitle).putExtra("kind", "movie")
        val sc = androidx.test.core.app.ActivityScenario.launch<de.inframax.flimmer.player.PlayerActivity>(intent)
        Thread.sleep(4000)
        sc.onActivity { a ->
            val v = a.window.decorView
            val bmp = Bitmap.createBitmap(v.width, v.height, Bitmap.Config.ARGB_8888).also { v.draw(android.graphics.Canvas(it)) }
            File(out, "s-player.png").outputStream().use { bmp.compress(Bitmap.CompressFormat.PNG, 100, it) }
            a.dispatchKeyEvent(android.view.KeyEvent(android.view.KeyEvent.ACTION_DOWN, android.view.KeyEvent.KEYCODE_DPAD_UP))
        }
        Thread.sleep(1000)
        sc.onActivity { a ->
            org.robolectric.shadows.ShadowLooper.idleMainLooper()
            val v = a.window.decorView
            val bmp = Bitmap.createBitmap(v.width, v.height, Bitmap.Config.ARGB_8888).also { v.draw(android.graphics.Canvas(it)) }
            File(out, "s-player-options.png").outputStream().use { bmp.compress(Bitmap.CompressFormat.PNG, 100, it) }
        }
        sc.close()
    }
}
