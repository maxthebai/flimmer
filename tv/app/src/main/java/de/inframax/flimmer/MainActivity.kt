package de.inframax.flimmer

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import de.inframax.flimmer.data.Detail
import de.inframax.flimmer.data.Title
import de.inframax.flimmer.player.PlayerActivity
import de.inframax.flimmer.ui.*

class MainActivity : ComponentActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val api = flimmer.api
        setContent {
            FlimmerTheme {
                Box(Modifier.fillMaxSize().background(FlimmerColors.Bg)) {
                    var ready by remember { mutableStateOf<Boolean?>(null) }
                    LaunchedEffect(Unit) {
                        val url = Prefs.serverUrl(this@MainActivity)
                        ready = if (url == null) false else {
                            api.baseUrl = url
                            val st = runCatching { api.authStatus() }.getOrNull()
                            // offline? still open the app – screens show their own error
                            st == null || !st.required || st.loggedIn
                        }
                    }
                    when (ready) {
                        null -> {}
                        false -> SetupScreen(onReady = { ready = true })
                        true -> AppNav(onChangeServer = { ready = false })
                    }
                }
            }
        }
    }

    @Composable
    private fun AppNav(onChangeServer: () -> Unit) {
        val nav = rememberNavController()
        val memories = remember { Section.entries.associateWith { FocusMemory() } }
        NavHost(nav, startDestination = "main") {
            composable("main") {
                MainScreen(
                    onOpen = { t -> nav.navigate("detail/${t.key}") },
                    onOpenKey = { k -> if (k.isNotBlank()) nav.navigate("detail/$k") },
                    onPlayTitle = { t ->
                        val src = t.play
                        if (src != null) play(src, t.key, t.title, t.poster, t.backdrop, t.kind) else nav.navigate("detail/${t.key}")
                    },
                    onPlayLive = { c -> play("live:${c.id}", "", c.name, null, null, "live") },
                    onChangeServer = onChangeServer,
                    memories = memories,
                )
            }
            composable("detail/{key}") { entry ->
                val key = entry.arguments?.getString("key") ?: return@composable
                DetailScreen(key) { src, d: Detail ->
                    play(src, d.key, d.displayTitle, d.displayPoster, d.displayBackdrop, d.kind)
                }
            }
        }
        // returning from detail: re-focus the card we opened
        DisposableEffect(nav) {
            val l = androidx.navigation.NavController.OnDestinationChangedListener { _, dest, _ ->
                if (dest.route == "main") memories.values.forEach { it.pending = it.key != null }
            }
            nav.addOnDestinationChangedListener(l)
            onDispose { nav.removeOnDestinationChangedListener(l) }
        }
    }

    private fun play(src: String, key: String, title: String, poster: String?, backdrop: String?, kind: String) {
        startActivity(
            Intent(this, PlayerActivity::class.java)
                .putExtra("src", src).putExtra("key", key).putExtra("title", title)
                .putExtra("poster", poster).putExtra("backdrop", backdrop).putExtra("kind", kind),
        )
    }

    override fun onResume() {
        super.onResume()
        // progress/downloads may have changed while playing
        flimmer.api.invalidate("/api/discover")
        flimmer.api.invalidate("/api/title")
    }
}
