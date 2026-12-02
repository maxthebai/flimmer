package de.inframax.flimmer

import android.content.Context
import android.graphics.Bitmap
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.annotation.LooperMode
import java.io.File

/**
 * Drives the real app with D-pad key presses against a running Flimmer server
 * and saves a screenshot after each step into build/screens.
 */
@OptIn(ExperimentalTestApi::class)
@RunWith(AndroidJUnit4::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@LooperMode(LooperMode.Mode.PAUSED)
@Config(sdk = [34], qualifiers = "w960dp-h540dp-land-television-xhdpi")
class TvUiTest {

    @get:Rule(order = 0) val prefs = object : org.junit.rules.ExternalResource() {
        override fun before() = Prefs.setServerUrl(ApplicationProvider.getApplicationContext<Context>(), System.getProperty("flimmer.server") ?: "http://127.0.0.1:8099")
    }
    @get:Rule(order = 1) val rule = createAndroidComposeRule<MainActivity>()

    private val out = File("build/screens").apply { mkdirs() }
    private var n = 0

    private fun shot(name: String) {
        rule.mainClock.advanceTimeBy(500)
        rule.waitForIdle()
        var bmp: Bitmap? = null
        rule.runOnUiThread {
            val v = rule.activity.window.decorView
            bmp = Bitmap.createBitmap(v.width, v.height, Bitmap.Config.ARGB_8888).also { v.draw(android.graphics.Canvas(it)) }
        }
        File(out, "%02d-%s.png".format(++n, name)).outputStream().use { bmp!!.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    private fun press(key: Key, times: Int = 1) {
        repeat(times) {
            rule.onRoot().performKeyInput { pressKey(key) }
            rule.mainClock.advanceTimeBy(450)
            rule.waitForIdle()
        }
    }

    private fun focusedText(): String {
        val nodes = rule.onAllNodes(SemanticsMatcher.expectValue(SemanticsProperties.Focused, true), useUnmergedTree = false).fetchSemanticsNodes()
        return nodes.joinToString(" | ") { n ->
            (n.config.getOrNull(SemanticsProperties.Text)?.joinToString { it.text }
                ?: n.config.getOrNull(SemanticsProperties.ContentDescription)?.joinToString() ?: "?")
        }
    }

    private fun waitFor(vararg texts: String, ms: Long = 30_000) {
        rule.waitUntil(ms) {
            rule.mainClock.advanceTimeBy(200)
            texts.any { rule.onAllNodesWithText(it, substring = true).fetchSemanticsNodes().isNotEmpty() }
        }
    }

    private fun back() {
        rule.runOnUiThread { rule.activity.onBackPressedDispatcher.onBackPressed() }
        rule.mainClock.advanceTimeBy(800)
        rule.waitForIdle()
    }

    @Before fun autoClock() { rule.mainClock.autoAdvance = false }

    @Test
    fun remoteNavigation() {
        val log = StringBuilder()
        fun step(label: String) { log.appendLine("$label -> ${focusedText()}"); println("STEP $label -> ${focusedText()}") }

        waitFor("Neue Spielfilme", "Serien", "Krimis")
        rule.mainClock.advanceTimeBy(1500)
        shot("home")
        step("start")
        press(Key.DirectionRight, 2); step("right x2"); shot("home-right")
        press(Key.DirectionDown); step("down"); shot("home-down")
        press(Key.DirectionDown); step("down 2"); shot("home-down2")
        press(Key.DirectionUp); step("up")
        press(Key.DirectionCenter)
        waitFor("Streamen", "Erste Folge", "Weiterschauen", "Anschauen", ms = 20_000)
        rule.mainClock.advanceTimeBy(1000)
        step("detail"); shot("detail")
        press(Key.DirectionRight); step("detail right")
        back()
        rule.mainClock.advanceTimeBy(1200)
        step("back to home"); shot("home-after-back")
        back(); step("back -> drawer"); shot("drawer")
        press(Key.DirectionDown, 2); step("drawer down x2 (Filme)")
        press(Key.DirectionCenter); rule.mainClock.advanceTimeBy(2500)
        waitFor("Beliebt", ms = 20_000)
        rule.mainClock.advanceTimeBy(3000)
        step("movies"); shot("movies")
        press(Key.DirectionDown); step("movies down"); shot("movies-down")
        File(out, "focus-log.txt").writeText(log.toString())
    }
}
