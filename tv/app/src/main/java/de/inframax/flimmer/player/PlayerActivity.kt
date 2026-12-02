@file:OptIn(UnstableApi::class, ExperimentalTvMaterial3Api::class)

package de.inframax.flimmer.player

import android.net.Uri
import android.os.Bundle
import android.view.KeyEvent
import android.view.ViewGroup
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.lifecycleScope
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.CaptionStyleCompat
import androidx.media3.ui.PlayerView
import androidx.tv.material3.*
import de.inframax.flimmer.Prefs
import de.inframax.flimmer.data.Episode
import de.inframax.flimmer.data.PlayInfo
import de.inframax.flimmer.flimmer
import de.inframax.flimmer.ui.FlimmerColors
import de.inframax.flimmer.ui.FlimmerTheme
import de.inframax.flimmer.ui.formatClock
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

class PlayerActivity : ComponentActivity() {

    private val api by lazy { flimmer.api }
    private lateinit var player: ExoPlayer

    private var src by mutableStateOf("")
    private var info by mutableStateOf<PlayInfo?>(null)
    private var error by mutableStateOf<String?>(null)
    private var osdVisible by mutableStateOf(true)
    private var flash by mutableStateOf<String?>(null)
    private var position by mutableLongStateOf(0L)
    private var duration by mutableLongStateOf(0L)
    private var playing by mutableStateOf(false)
    private var buffering by mutableStateOf(true)
    private var subtitlesOn by mutableStateOf(false)
    private var optionsOpen by mutableStateOf(false)
    private var nextEpisode by mutableStateOf<Episode?>(null)
    private var countdown by mutableIntStateOf(0)
    private var usingLocal = false
    private var quality = "hd"
    private var lastSave = 0L
    private var hideJob: Job? = null
    private var flashJob: Job? = null
    private var seekRepeat = 0

    private val titleKey by lazy { intent.getStringExtra("key").orEmpty() }
    private val isLive get() = info?.live == true || src.startsWith("live:")

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        src = intent.getStringExtra("src") ?: return finish()
        quality = Prefs.quality(this)

        val dataSource = OkHttpDataSource.Factory(api.http).setUserAgent("FlimmerTV")
        player = ExoPlayer.Builder(this)
            .setMediaSourceFactory(DefaultMediaSourceFactory(dataSource))
            .setSeekBackIncrementMs(10_000)
            .setSeekForwardIncrementMs(10_000)
            .build()
        player.trackSelectionParameters = player.trackSelectionParameters.buildUpon()
            .setPreferredAudioLanguage("de")
            .setPreferredTextLanguage("de")
            .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
            .build()
        player.addListener(object : Player.Listener {
            override fun onIsPlayingChanged(isPlaying: Boolean) {
                playing = isPlaying
                window.decorView.keepScreenOn = isPlaying
                if (!isPlaying) showOsd(autoHide = false) else showOsd()
            }

            override fun onPlaybackStateChanged(state: Int) {
                buffering = state == Player.STATE_BUFFERING
                if (state == Player.STATE_READY) duration = player.duration.coerceAtLeast(0)
                if (state == Player.STATE_ENDED) onEnded()
            }

            override fun onPlayerError(e: PlaybackException) {
                val local = info?.localJfId
                if (!usingLocal && local != null) {
                    usingLocal = true
                    flashMsg("Mediathek nicht erreichbar – spiele deine gespeicherte Kopie")
                    load("jf:$local", keepPosition = true)
                } else {
                    error = if (src.startsWith("mvw:")) "Video nicht abrufbar – eventuell depubliziert oder nur in Deutschland verfügbar." else "Wiedergabefehler: ${e.errorCodeName}"
                }
            }
        })

        setContent {
            FlimmerTheme {
                PlayerUi()
            }
        }
        load(src)
        // position ticker + periodic progress save
        lifecycleScope.launch {
            while (isActive) {
                position = player.currentPosition.coerceAtLeast(0)
                if (player.duration > 0) duration = player.duration
                if (playing && System.currentTimeMillis() - lastSave > 10_000) saveProgress()
                delay(500)
            }
        }
    }

    private fun load(newSrc: String, keepPosition: Boolean = false) {
        val keep = if (keepPosition) player.currentPosition else 0L
        error = null
        lifecycleScope.launch {
            val pi = runCatching { api.play(newSrc) }.getOrElse {
                error = it.message ?: "Nicht verfügbar"
                return@launch
            }
            src = newSrc
            info = pi
            nextEpisode = null
            val url = if (newSrc.startsWith("mvw:") && pi.qualities != null) {
                when (quality) { "low" -> pi.qualities.low; "sd" -> pi.qualities.sd; else -> pi.qualities.hd } ?: pi.url
            } else pi.url
            val absUrl = api.abs(url) ?: return@launch
            val item = MediaItem.Builder()
                .setUri(Uri.parse(absUrl))
                .apply { if (pi.type == "hls" || absUrl.contains(".m3u8")) setMimeType(MimeTypes.APPLICATION_M3U8) }
                .setSubtitleConfigurations(pi.subtitles.mapNotNull { s ->
                    api.abs(s.url)?.let {
                        MediaItem.SubtitleConfiguration.Builder(Uri.parse(it)).setMimeType(MimeTypes.TEXT_VTT).setLanguage(s.lang).setLabel(s.label).build()
                    }
                })
                .build()
            player.setMediaItem(item)
            player.prepare()
            val start = if (keep > 0) keep else (pi.startAt * 1000).toLong()
            val dur = (pi.duration ?: 0.0) * 1000
            if (!pi.live && start > 5000 && (dur <= 0 || start < dur - 15_000)) player.seekTo(start)
            player.playWhenReady = true
            applySubtitles()
            showOsd()
        }
    }

    private fun applySubtitles() {
        player.trackSelectionParameters = player.trackSelectionParameters.buildUpon().setTrackTypeDisabled(C.TRACK_TYPE_TEXT, !subtitlesOn).build()
    }

    private fun saveProgress(stopped: Boolean = false) {
        val pi = info ?: return
        if (pi.progressKey.isEmpty() || isLive) return
        val pos = player.currentPosition / 1000.0
        val dur = player.duration.takeIf { it > 0 }?.div(1000.0) ?: return
        lastSave = System.currentTimeMillis()
        val body = buildJsonObject {
            put("key", pi.progressKey)
            put("position", pos)
            put("duration", dur)
            pi.jfId?.let { put("jfId", it) }
            put("stopped", stopped)
            put("meta", buildJsonObject {
                put("key", titleKey.ifEmpty { pi.progressKey })
                put("kind", intent.getStringExtra("kind") ?: "movie")
                put("title", intent.getStringExtra("title") ?: pi.title)
                intent.getStringExtra("poster")?.let { put("poster", it) }
                (intent.getStringExtra("backdrop") ?: pi.backdrop)?.let { put("backdrop", it) }
                put("play", src)
            })
        }.toString()
        lifecycleScope.launch { api.saveProgress(body) }
    }

    private fun onEnded() {
        saveProgress(stopped = true)
        if (isLive || titleKey.isEmpty()) { finish(); return }
        lifecycleScope.launch {
            val d = runCatching { api.title(titleKey) }.getOrNull()
            val eps = d?.episodes.orEmpty()
            val currentId = src.substringAfter(':')
            val idx = eps.indexOfFirst { it.id == currentId }
            val next = if (idx >= 0) eps.getOrNull(idx + 1) else null
            if (next == null) { finish(); return@launch }
            nextEpisode = next
            countdown = 10
            while (countdown > 0 && nextEpisode != null) { delay(1000); countdown-- }
            if (nextEpisode != null) playNext()
        }
    }

    private fun playNext() {
        val n = nextEpisode ?: return
        nextEpisode = null
        usingLocal = false
        load((if (src.startsWith("jf:")) "jf:" else "mvw:") + n.id)
    }

    private fun showOsd(autoHide: Boolean = true) {
        osdVisible = true
        hideJob?.cancel()
        if (autoHide) hideJob = lifecycleScope.launch { delay(4000); if (player.isPlaying && !optionsOpen) osdVisible = false }
    }

    private fun flashMsg(text: String) {
        flash = text
        flashJob?.cancel()
        flashJob = lifecycleScope.launch { delay(1300); flash = null }
    }

    private fun seekBy(ms: Long) {
        if (isLive) return
        val target = (player.currentPosition + ms).coerceIn(0, (player.duration.takeIf { it > 0 } ?: Long.MAX_VALUE) - 1000)
        player.seekTo(target)
        position = target
        flashMsg((if (ms > 0) "+" else "−") + "${kotlin.math.abs(ms) / 1000} s")
        showOsd()
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (optionsOpen || nextEpisode != null || error != null) return super.dispatchKeyEvent(event)
        if (event.action != KeyEvent.ACTION_DOWN) return super.dispatchKeyEvent(event)
        when (event.keyCode) {
            KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER, KeyEvent.KEYCODE_SPACE,
            KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, KeyEvent.KEYCODE_HEADSETHOOK -> {
                if (event.repeatCount == 0) {
                    if (player.isPlaying) player.pause() else player.play()
                    flashMsg(if (player.isPlaying) "▶" else "❚❚")
                }
                return true
            }
            KeyEvent.KEYCODE_MEDIA_PLAY -> { player.play(); return true }
            KeyEvent.KEYCODE_MEDIA_PAUSE -> { player.pause(); return true }
            KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> {
                seekRepeat = if (event.repeatCount == 0) 0 else seekRepeat + 1
                seekBy(if (event.keyCode == KeyEvent.KEYCODE_MEDIA_FAST_FORWARD) 30_000L else if (seekRepeat > 8) 60_000L else if (seekRepeat > 3) 30_000L else 10_000L)
                return true
            }
            KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_MEDIA_REWIND -> {
                seekRepeat = if (event.repeatCount == 0) 0 else seekRepeat + 1
                seekBy(-(if (event.keyCode == KeyEvent.KEYCODE_MEDIA_REWIND) 30_000L else if (seekRepeat > 8) 60_000L else if (seekRepeat > 3) 30_000L else 10_000L))
                return true
            }
            KeyEvent.KEYCODE_DPAD_DOWN, KeyEvent.KEYCODE_CAPTIONS -> {
                if (event.repeatCount == 0) toggleSubtitles()
                return true
            }
            KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_MENU -> {
                if (event.repeatCount == 0) { optionsOpen = true; showOsd(autoHide = false) }
                return true
            }
        }
        return super.dispatchKeyEvent(event)
    }

    private fun toggleSubtitles() {
        if (info?.subtitles.isNullOrEmpty() && !src.startsWith("jf:")) { flashMsg("Keine Untertitel"); return }
        subtitlesOn = !subtitlesOn
        applySubtitles()
        flashMsg(if (subtitlesOn) "Untertitel an" else "Untertitel aus")
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        when {
            optionsOpen -> { optionsOpen = false; showOsd() }
            nextEpisode != null -> { nextEpisode = null; finish() }
            else -> { saveProgress(stopped = true); super.onBackPressed() }
        }
    }

    override fun onStop() {
        super.onStop()
        saveProgress(stopped = true)
        player.pause()
    }

    override fun onDestroy() {
        player.release()
        super.onDestroy()
    }

    // ------------------------------------------------------------ UI

    @Composable
    private fun PlayerUi() {
        Box(Modifier.fillMaxSize().background(Color.Black)) {
            AndroidView(
                factory = { ctx ->
                    PlayerView(ctx).apply {
                        useController = false
                        resizeMode = AspectRatioFrameLayout.RESIZE_MODE_FIT
                        setShutterBackgroundColor(android.graphics.Color.BLACK)
                        layoutParams = FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
                        subtitleView?.setStyle(CaptionStyleCompat(android.graphics.Color.WHITE, 0x99000000.toInt(), android.graphics.Color.TRANSPARENT, CaptionStyleCompat.EDGE_TYPE_DROP_SHADOW, android.graphics.Color.BLACK, null))
                        subtitleView?.setFractionalTextSize(0.055f)
                        player = this@PlayerActivity.player
                    }
                },
                modifier = Modifier.fillMaxSize(),
            )

            if (buffering && error == null) {
                Box(Modifier.align(Alignment.Center).size(64.dp)) {
                    androidx.compose.material3.CircularProgressIndicator(color = FlimmerColors.Accent, modifier = Modifier.fillMaxSize())
                }
            }

            flash?.let {
                Text(
                    it, color = Color.White, fontSize = 34.sp,
                    modifier = Modifier.align(Alignment.Center).clip(RoundedCornerShape(18.dp)).background(Color(0xB3000000)).padding(horizontal = 30.dp, vertical = 16.dp),
                )
            }

            AnimatedVisibility(osdVisible || !playing, enter = fadeIn(), exit = fadeOut(), modifier = Modifier.fillMaxSize()) {
                Box(Modifier.fillMaxSize()) {
                    // top: title
                    Box(Modifier.fillMaxWidth().background(Brush.verticalGradient(listOf(Color(0xCC000000), Color.Transparent))).padding(start = 48.dp, top = 28.dp, end = 48.dp, bottom = 40.dp)) {
                        Column {
                            Text(info?.title ?: intent.getStringExtra("title").orEmpty(), style = MaterialTheme.typography.headlineSmall, color = Color.White, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            if (usingLocal || src.startsWith("jf:")) Text("Aus deiner Bibliothek", color = FlimmerColors.Muted)
                        }
                    }
                    // bottom: progress
                    Column(
                        Modifier.align(Alignment.BottomCenter).fillMaxWidth()
                            .background(Brush.verticalGradient(listOf(Color.Transparent, Color(0xE6000000))))
                            .padding(start = 48.dp, end = 48.dp, top = 60.dp, bottom = 30.dp),
                    ) {
                        if (isLive) {
                            Text("● LIVE", color = FlimmerColors.Red, style = MaterialTheme.typography.titleMedium)
                        } else {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                androidx.tv.material3.Icon(if (playing) Icons.Default.Pause else Icons.Default.PlayArrow, null, tint = Color.White, modifier = Modifier.size(34.dp))
                                Spacer(Modifier.width(16.dp))
                                Text(formatClock(position / 1000.0), color = Color.White, style = MaterialTheme.typography.titleMedium)
                                Spacer(Modifier.width(16.dp))
                                Box(Modifier.weight(1f).height(6.dp).clip(RoundedCornerShape(3.dp)).background(Color(0x55FFFFFF))) {
                                    val f = if (duration > 0) (position.toFloat() / duration).coerceIn(0f, 1f) else 0f
                                    Box(Modifier.fillMaxWidth(f).fillMaxHeight().background(FlimmerColors.Accent))
                                }
                                Spacer(Modifier.width(16.dp))
                                Text(formatClock(duration / 1000.0), color = Color.White, style = MaterialTheme.typography.titleMedium)
                                if (subtitlesOn) { Spacer(Modifier.width(14.dp)); androidx.tv.material3.Icon(Icons.Default.ClosedCaption, null, tint = Color.White) }
                            }
                        }
                        Text(
                            if (isLive) "OK: Pause · ▲: Optionen · Zurück: beenden" else "OK: Pause · ◀ ▶: spulen (halten = schneller) · ▼: Untertitel · ▲: Optionen",
                            color = FlimmerColors.Muted, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(top = 12.dp).align(Alignment.CenterHorizontally),
                        )
                    }
                }
            }

            if (optionsOpen) OptionsPanel()
            nextEpisode?.let { NextUp(it) }
            error?.let { ErrorBox(it) }
        }
    }

    @Composable
    private fun BoxScope.OptionsPanel() {
        val first = remember { FocusRequester() }
        Column(
            Modifier.align(Alignment.CenterEnd).padding(end = 48.dp).width(360.dp).clip(RoundedCornerShape(18.dp)).background(Color(0xF0161D2F)).padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Text("Optionen", style = MaterialTheme.typography.titleLarge, color = Color.White)
            OptionItem(if (subtitlesOn) "Untertitel ausschalten" else "Untertitel einschalten", Icons.Default.ClosedCaption, Modifier.focusRequester(first)) { toggleSubtitles() }
            if (src.startsWith("mvw:") && info?.qualities != null) {
                for ((q, label) in listOf("hd" to "Qualität: HD", "sd" to "Qualität: SD", "low" to "Qualität: niedrig")) {
                    OptionItem(label + if (q == quality) "  ✓" else "", Icons.Default.HighQuality) {
                        if (q != quality) { quality = q; Prefs.setQuality(this@PlayerActivity, q); load(src, keepPosition = true) }
                        optionsOpen = false
                    }
                }
            }
            if (!isLive) OptionItem("Von vorne beginnen", Icons.Default.Replay) { player.seekTo(0); optionsOpen = false }
            OptionItem("Schließen", Icons.Default.Close) { optionsOpen = false; showOsd() }
        }
        LaunchedEffect(Unit) { delay(60); runCatching { first.requestFocus() } }
    }

    @Composable
    private fun OptionItem(text: String, icon: androidx.compose.ui.graphics.vector.ImageVector, modifier: Modifier = Modifier, onClick: () -> Unit) {
        Surface(
            onClick = onClick,
            modifier = modifier.fillMaxWidth(),
            shape = ClickableSurfaceDefaults.shape(RoundedCornerShape(12.dp)),
            scale = ClickableSurfaceDefaults.scale(focusedScale = 1.02f),
            colors = ClickableSurfaceDefaults.colors(containerColor = Color(0x22FFFFFF), contentColor = Color.White, focusedContainerColor = Color.White, focusedContentColor = FlimmerColors.Bg),
        ) {
            Row(Modifier.padding(horizontal = 16.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                androidx.tv.material3.Icon(icon, null)
                Spacer(Modifier.width(12.dp))
                Text(text, style = MaterialTheme.typography.titleMedium)
            }
        }
    }

    @Composable
    private fun BoxScope.NextUp(e: Episode) {
        val fr = remember { FocusRequester() }
        Column(
            Modifier.align(Alignment.BottomEnd).padding(48.dp).width(420.dp).clip(RoundedCornerShape(18.dp)).background(Color(0xF0161D2F)).padding(22.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Text("Nächste Folge in $countdown s", color = FlimmerColors.Muted)
            Text(e.title, style = MaterialTheme.typography.titleLarge, color = Color.White, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                de.inframax.flimmer.ui.ActionButton("Jetzt abspielen", Icons.Default.SkipNext, { playNext() }, primary = true, modifier = Modifier.focusRequester(fr))
                de.inframax.flimmer.ui.ActionButton("Beenden", Icons.Default.Close, { nextEpisode = null; finish() })
            }
        }
        LaunchedEffect(Unit) { delay(60); runCatching { fr.requestFocus() } }
    }

    @Composable
    private fun BoxScope.ErrorBox(msg: String) {
        val fr = remember { FocusRequester() }
        Column(
            Modifier.align(Alignment.Center).width(560.dp).clip(RoundedCornerShape(18.dp)).background(Color(0xF0161D2F)).padding(28.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            androidx.tv.material3.Icon(Icons.Default.ErrorOutline, null, tint = FlimmerColors.Amber, modifier = Modifier.size(48.dp))
            Text(msg, color = Color.White, style = MaterialTheme.typography.titleMedium)
            de.inframax.flimmer.ui.ActionButton("Zurück", Icons.Default.ArrowBack, { finish() }, primary = true, modifier = Modifier.focusRequester(fr))
        }
        LaunchedEffect(Unit) { delay(60); runCatching { fr.requestFocus() } }
    }
}
