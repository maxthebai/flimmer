@file:OptIn(ExperimentalTvMaterial3Api::class, ExperimentalComposeUiApi::class)

package de.inframax.flimmer.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.focusRestorer
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.tv.material3.*
import de.inframax.flimmer.data.Detail
import de.inframax.flimmer.data.DownloadItem
import de.inframax.flimmer.data.Episode
import de.inframax.flimmer.data.Title
import de.inframax.flimmer.flimmer
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

@Composable
fun DetailScreen(key: String, onPlay: (src: String, d: Detail) -> Unit) {
    val api = LocalContext.current.flimmer.api
    val scope = rememberCoroutineScope()
    var d by remember { mutableStateOf<Detail?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var downloads by remember { mutableStateOf<List<DownloadItem>>(emptyList()) }
    var subscribed by remember { mutableStateOf<Boolean?>(null) }
    var showVersions by remember { mutableStateOf(false) }
    var variant by remember { mutableStateOf<String?>(null) }
    var toast by remember { mutableStateOf<String?>(null) }
    var episodeMenu by remember { mutableStateOf<Episode?>(null) }
    val playFocus = remember { FocusRequester() }

    LaunchedEffect(key) {
        runCatching { api.title(key) }.onSuccess { d = it }.onFailure { error = it.message }
    }
    val detail = d
    LaunchedEffect(detail?.key) {
        if (detail != null && detail.isSeries && !detail.isLibrary) subscribed = runCatching { api.subscription(key) }.getOrDefault(false)
    }
    // refresh download state while something is running
    LaunchedEffect(detail?.key) {
        if (detail == null || detail.isLibrary) return@LaunchedEffect
        while (true) {
            downloads = runCatching { api.downloads() }.getOrDefault(downloads)
            delay(if (downloads.any { it.status == "downloading" || it.status == "queued" }) 2500 else 15000)
        }
    }
    LaunchedEffect(toast) { if (toast != null) { delay(3500); toast = null } }

    if (detail == null) {
        Box(Modifier.fillMaxSize().background(FlimmerColors.Bg)) { if (error != null) CenterMessage("Nicht verfügbar", error) }
        return
    }

    val versionIds = (detail.variants.map { it.id } + listOfNotNull(detail.entry?.id)).toSet()
    val movieDl = downloads.firstOrNull { it.mvwId in versionIds && it.status != "canceled" && it.status != "error" }
    val downloaded = !detail.isSeries && !detail.isLibrary && (movieDl?.status == "done" || detail.inLibrary == true)
    val playId = variant ?: movieDl?.takeIf { it.status == "done" }?.mvwId ?: detail.entry?.id
    val firstEpisode = detail.episodes.firstOrNull { it.progress != null && it.progress.fraction < 0.94f } ?: detail.episodes.firstOrNull()

    Box(Modifier.fillMaxSize()) {
        HeroBackdrop(Title(key = detail.key, title = detail.displayTitle, backdrop = detail.displayBackdrop, poster = detail.displayPoster))
        run {
            LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 60.dp)) {
                item("head") {
                    Column(Modifier.padding(start = 56.dp, top = 44.dp, end = 56.dp).fillMaxWidth(0.6f)) {
                        Text(detail.displayTitle, fontSize = 34.sp, fontWeight = androidx.compose.ui.text.font.FontWeight.ExtraBold, lineHeight = 38.sp, color = Color.White, maxLines = 2, overflow = TextOverflow.Ellipsis)
                        Spacer(Modifier.height(10.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) {
                            Badge(if (detail.isSeries) "SERIE" else "FILM", if (detail.isSeries) Color(0xE69333EA) else Color(0xE63B82F6))
                            (detail.tmdb?.rating ?: detail.rating)?.takeIf { it > 0 }?.let {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Icon(Icons.Default.Star, null, tint = FlimmerColors.Amber, modifier = Modifier.size(18.dp))
                                    Text(" %.1f".format(it), color = FlimmerColors.Amber, style = MaterialTheme.typography.titleMedium)
                                }
                            }
                            (detail.tmdb?.year ?: detail.year)?.let { Text("$it", color = FlimmerColors.Muted, style = MaterialTheme.typography.titleMedium) }
                            val runtime = detail.tmdb?.runtime?.let { it * 60.0 } ?: detail.entry?.duration ?: detail.duration
                            if (!detail.isSeries) formatDuration(runtime).takeIf { it.isNotEmpty() }?.let { Text(it, color = FlimmerColors.Muted, style = MaterialTheme.typography.titleMedium) }
                            if (detail.isSeries) Text("${detail.episodes.size} Folgen", color = FlimmerColors.Muted, style = MaterialTheme.typography.titleMedium)
                            detail.channel?.let { Text(it, color = FlimmerColors.Muted, style = MaterialTheme.typography.titleMedium) }
                            if (detail.entry?.hasSubtitle == true) Text("UT", color = FlimmerColors.Muted, style = MaterialTheme.typography.titleMedium)
                        }
                        val genres = detail.tmdb?.genres?.ifEmpty { null } ?: detail.genres
                        if (genres.isNotEmpty()) Text(genres.take(3).joinToString(" · "), color = FlimmerColors.Muted, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.padding(top = 6.dp))
                        detail.displayOverview?.let {
                            Text(it, fontSize = 15.sp, lineHeight = 21.sp, color = Color(0xFFD1D5DB), maxLines = 4, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 12.dp))
                        }
                        val people = listOfNotNull(
                            detail.tmdb?.director?.let { "Regie: $it" },
                            detail.tmdb?.cast?.take(4)?.joinToString(", ") { it.name }?.takeIf { it.isNotEmpty() }?.let { "Mit: $it" },
                        )
                        if (people.isNotEmpty()) Text(people.joinToString("   "), style = MaterialTheme.typography.bodyMedium, color = FlimmerColors.Muted, modifier = Modifier.padding(top = 10.dp), maxLines = 2)

                        Spacer(Modifier.height(26.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(14.dp), modifier = Modifier.focusRestorer()) {
                            when {
                                detail.isSeries && firstEpisode != null -> ActionButton(
                                    if (firstEpisode.progress != null) "Weiterschauen" else "Erste Folge",
                                    Icons.Default.PlayArrow,
                                    { onPlay(if (detail.isLibrary) "jf:${firstEpisode.id}" else "mvw:${firstEpisode.id}", detail) },
                                    primary = true, modifier = Modifier.focusRequester(playFocus),
                                )
                                detail.isLibrary && detail.jfId != null -> ActionButton("Abspielen", Icons.Default.PlayArrow, { onPlay("jf:${detail.jfId}", detail) }, primary = true, modifier = Modifier.focusRequester(playFocus))
                                playId != null -> ActionButton(
                                    when {
                                        (detail.progress?.position ?: 0.0) > 30 -> "Weiterschauen"
                                        downloaded -> "Anschauen"
                                        else -> "Streamen"
                                    },
                                    Icons.Default.PlayArrow,
                                    { onPlay("mvw:$playId", detail) },
                                    primary = true, modifier = Modifier.focusRequester(playFocus),
                                )
                            }
                            if (!detail.isSeries && !detail.isLibrary && playId != null) {
                                when {
                                    downloaded -> ActionButton("Heruntergeladen", Icons.Default.CheckCircle, {}, tint = FlimmerColors.Green, enabled = true)
                                    movieDl != null -> {
                                        val pct = if (movieDl.total > 0) (movieDl.bytes * 100 / movieDl.total) else 0
                                        ActionButton(if (movieDl.status == "queued") "Wartet …" else "Lädt $pct %", Icons.Default.Downloading, {})
                                    }
                                    else -> ActionButton("Herunterladen", Icons.Default.Download, {
                                        scope.launch {
                                            runCatching { api.download(playId) }
                                                .onSuccess { toast = "Download gestartet"; downloads = runCatching { api.downloads() }.getOrDefault(downloads) }
                                                .onFailure { toast = it.message }
                                        }
                                    })
                                }
                            }
                            if (detail.variants.size > 1) ActionButton("Fassung", Icons.Default.Tune, { showVersions = true })
                            if (detail.isSeries && !detail.isLibrary && subscribed != null) {
                                ActionButton(if (subscribed == true) "Abonniert" else "Abonnieren", if (subscribed == true) Icons.Default.NotificationsActive else Icons.Default.NotificationsNone, {
                                    scope.launch {
                                        runCatching {
                                            if (subscribed == true) api.unsubscribe(key) else api.subscribe(key, detail.displayTitle, detail.displayPoster ?: detail.displayBackdrop)
                                        }.onSuccess {
                                            subscribed = subscribed != true
                                            toast = if (subscribed == true) "Neue Folgen werden automatisch geladen" else "Abo beendet"
                                        }.onFailure { toast = it.message }
                                    }
                                }, tint = if (subscribed == true) FlimmerColors.Amber else null)
                            }
                        }
                        if (downloaded) Text("Liegt in deiner Bibliothek – „Anschauen“ spielt deine gespeicherte Kopie.", color = FlimmerColors.Green, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(top = 12.dp))
                        toast?.let { Text(it, color = FlimmerColors.Accent, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.padding(top = 12.dp)) }
                    }
                }
                if (detail.isSeries && detail.episodes.isNotEmpty()) {
                    item("episodes") {
                        EpisodesSection(detail, downloads, onPlay = { e -> onPlay(if (detail.isLibrary) "jf:${e.id}" else "mvw:${e.id}", detail) }, onMenu = { episodeMenu = it },
                            onDownloadSeason = { season ->
                                scope.launch { runCatching { api.downloadSeason(key, season) }.onSuccess { toast = "Staffel wird heruntergeladen" }.onFailure { toast = it.message } }
                            })
                    }
                }
            }
        }
    }

    LaunchedEffect(detail.key) { delay(120); runCatching { playFocus.requestFocus() } }

    if (showVersions) {
        ChoiceDialog("Fassung wählen", detail.variants.map { it.id to it.label }, playId, onDismiss = { showVersions = false }) { variant = it; showVersions = false }
    }
    episodeMenu?.let { e ->
        val opts = buildList {
            add("play" to "Abspielen")
            if (!detail.isLibrary && e.inLibrary != true && downloads.none { it.mvwId == e.id && it.status != "error" && it.status != "canceled" }) add("download" to "Herunterladen")
        }
        ChoiceDialog(e.title, opts, null, onDismiss = { episodeMenu = null }) { choice ->
            episodeMenu = null
            if (choice == "play") onPlay(if (detail.isLibrary) "jf:${e.id}" else "mvw:${e.id}", detail)
            else scope.launch {
                runCatching { api.download(e.id, key) }.onSuccess { toast = "Folge wird heruntergeladen"; downloads = runCatching { api.downloads() }.getOrDefault(downloads) }.onFailure { toast = it.message }
            }
        }
    }
}

@Composable
private fun EpisodesSection(d: Detail, downloads: List<DownloadItem>, onPlay: (Episode) -> Unit, onMenu: (Episode) -> Unit, onDownloadSeason: (Int) -> Unit) {
    val seasons = d.seasons.ifEmpty { d.episodes.map { it.season }.distinct() }.sortedWith(compareBy({ it == 0 }, { it }))
    var season by remember { mutableIntStateOf(seasons.firstOrNull() ?: 0) }
    val eps = d.episodes.filter { it.season == season }
    fun label(s: Int) = when {
        s == 0 -> if (d.isLibrary) "Specials" else "Weitere Folgen"
        s > 1900 -> "$s"
        else -> "Staffel $s"
    }
    Column(Modifier.padding(top = 26.dp)) {
        Row(Modifier.padding(start = 56.dp, bottom = 6.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Text("Folgen", fontSize = 20.sp, fontWeight = androidx.compose.ui.text.font.FontWeight.Bold, modifier = Modifier.padding(end = 14.dp))
            if (seasons.size > 1) ChipTabs(seasons.map { it.toString() to label(it) }, season.toString(), null) { season = it.toInt() }
            if (!d.isLibrary && eps.size > 1) {
                Spacer(Modifier.width(16.dp))
                ActionButton("${label(season)} laden", Icons.Default.Download, { onDownloadSeason(season) })
            }
        }
        PivotScroll(leading = 56.dp) {
            LazyRow(
                contentPadding = PaddingValues(horizontal = 56.dp, vertical = 14.dp),
                horizontalArrangement = Arrangement.spacedBy(20.dp),
                modifier = Modifier.focusRestorer(),
            ) {
                items(eps, key = { it.id }) { e ->
                    val dl = downloads.firstOrNull { it.mvwId == e.id && it.status != "canceled" }
                    WideCard(
                        title = (if (e.episode != null && e.season < 1900) "${e.episode}. " else "") + e.title,
                        subtitle = listOfNotNull(formatDuration(e.duration).ifEmpty { null }, when {
                            e.inLibrary == true || dl?.status == "done" -> "✓ heruntergeladen"
                            dl?.status == "downloading" -> "lädt ${if (dl.total > 0) dl.bytes * 100 / dl.total else 0} %"
                            dl?.status == "queued" -> "wartet auf Download"
                            else -> null
                        }).joinToString(" · "),
                        image = e.thumb ?: d.displayBackdrop ?: d.displayPoster,
                        channel = d.channel,
                        progress = e.progress?.fraction,
                        onClick = { onPlay(e) },
                        onLongClick = { onMenu(e) },
                        width = 196.dp,
                    )
                }
            }
        }
        Text("Lange OK drücken für mehr Optionen", style = MaterialTheme.typography.bodyMedium, color = FlimmerColors.Muted, modifier = Modifier.padding(start = 56.dp))
    }
}

@Composable
fun ChoiceDialog(title: String, options: List<Pair<String, String>>, selected: String?, onDismiss: () -> Unit, onChoose: (String) -> Unit) {
    val first = remember { FocusRequester() }
    Dialog(onDismissRequest = onDismiss) {
        Column(
            Modifier.width(460.dp).clip(RoundedCornerShape(18.dp)).background(FlimmerColors.SurfaceHigh).padding(24.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Text(title, style = MaterialTheme.typography.titleLarge, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Spacer(Modifier.height(6.dp))
            options.forEachIndexed { i, (id, label) ->
                Surface(
                    onClick = { onChoose(id) },
                    modifier = Modifier.fillMaxWidth().then(if ((selected == null && i == 0) || id == selected) Modifier.focusRequester(first) else Modifier),
                    shape = ClickableSurfaceDefaults.shape(RoundedCornerShape(12.dp)),
                    scale = ClickableSurfaceDefaults.scale(focusedScale = 1.02f),
                    colors = ClickableSurfaceDefaults.colors(
                        containerColor = Color(0x22FFFFFF), contentColor = Color.White,
                        focusedContainerColor = Color.White, focusedContentColor = FlimmerColors.Bg,
                    ),
                ) {
                    Row(Modifier.padding(horizontal = 18.dp, vertical = 14.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(label, style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
                        if (id == selected) Icon(Icons.Default.Check, null)
                    }
                }
            }
        }
    }
    LaunchedEffect(Unit) { delay(80); runCatching { first.requestFocus() } }
}
