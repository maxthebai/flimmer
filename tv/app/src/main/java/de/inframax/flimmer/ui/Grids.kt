@file:OptIn(ExperimentalTvMaterial3Api::class, ExperimentalComposeUiApi::class)

package de.inframax.flimmer.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Search
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.foundation.focusGroup
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.focusRestorer
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.*
import de.inframax.flimmer.data.LiveChannel
import de.inframax.flimmer.data.Title
import de.inframax.flimmer.flimmer
import kotlinx.coroutines.delay

/** Poster grid with a hero header showing the focused title. Pages are loaded as you scroll. */
@Composable
fun PosterGridScreen(
    header: @Composable (headerFocus: FocusRequester?) -> Unit,
    items: List<Title>,
    loading: Boolean,
    memory: FocusMemory,
    onOpen: (Title) -> Unit,
    onNeedMore: () -> Unit,
    contentFocus: FocusRequester,
    empty: String = "Nichts gefunden",
    autoFocus: Boolean = true,
) {
    var focused by remember { mutableStateOf<Title?>(null) }
    Box(Modifier.fillMaxSize()) {
        HeroBackdrop(focused ?: items.firstOrNull())
        Column(Modifier.fillMaxSize()) {
            Box(Modifier.padding(start = 48.dp, top = 28.dp, end = 48.dp)) { header(if (items.isEmpty()) contentFocus else null) }
            HeroInfo(focused, Modifier.padding(start = 48.dp, top = 10.dp).height(130.dp))
            if (items.isEmpty()) {
                if (loading) LoadingRow() else CenterMessage(empty)
                return@Column
            }
            val state = rememberLazyGridState()
            PivotScroll(leading = 16.dp) {
                LazyVerticalGrid(
                    columns = GridCells.Adaptive(PosterWidth),
                    state = state,
                    contentPadding = PaddingValues(start = 48.dp, end = 48.dp, top = 12.dp, bottom = 160.dp),
                    horizontalArrangement = Arrangement.spacedBy(16.dp),
                    verticalArrangement = Arrangement.spacedBy(20.dp),
                    modifier = Modifier.fillMaxSize().focusRestorer(),
                ) {
                    items(items, key = { it.key }) { t ->
                        val fr = rememberRestoreRequester(t.key, memory)
                        PosterCard(
                            t,
                            onClick = { memory.key = t.key; onOpen(t) },
                            onFocused = {
                                focused = it
                                if (items.indexOf(it) > items.size - 14) onNeedMore()
                            },
                            modifier = Modifier.focusRequester(fr),
                            focusRequester = if (t === items.first()) contentFocus else null,
                        )
                    }
                }
            }
        }
    }
    var autoFocused by remember { mutableStateOf(false) }
    LaunchedEffect(items.isNotEmpty()) {
        if (items.isNotEmpty()) {
            delay(120)
            if (memory.key != null && items.any { it.key == memory.key }) memory.pending = true
            else if (!autoFocused && autoFocus) runCatching { contentFocus.requestFocus() }
            autoFocused = true
        }
    }
}

/** Two or three tabs as pill chips. */
@Composable
fun ChipTabs(options: List<Pair<String, String>>, selected: String, focusRequester: FocusRequester? = null, onSelect: (String) -> Unit) {
    val selReq = focusRequester ?: remember { FocusRequester() }
    // Von oben/unten kommend landet der Fokus immer auf dem aktiven Tab
    Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.focusProperties { enter = { selReq } }.focusGroup()) {
        for ((id, label) in options) {
            val sel = id == selected
            Surface(
                onClick = { onSelect(id) },
                modifier = if (sel) Modifier.focusRequester(selReq) else Modifier,
                shape = ClickableSurfaceDefaults.shape(RoundedCornerShape(50)),
                scale = ClickableSurfaceDefaults.scale(focusedScale = 1.05f),
                colors = ClickableSurfaceDefaults.colors(
                    containerColor = if (sel) FlimmerColors.AccentStrong else Color(0x33FFFFFF),
                    contentColor = Color.White,
                    focusedContainerColor = Color.White,
                    focusedContentColor = FlimmerColors.Bg,
                ),
            ) {
                Text(label, fontSize = 14.sp, modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp))
            }
        }
    }
}

@Composable
fun BrowseScreen(kind: String, memory: FocusMemory, onOpen: (Title) -> Unit, contentFocus: FocusRequester) {
    val api = LocalContext.current.flimmer.api
    var sort by rememberSaveableString("browse-sort-$kind", "popular")
    val items = remember(sort) { mutableStateListOf<Title>() }
    var page by remember(sort) { mutableIntStateOf(0) }
    var hasMore by remember(sort) { mutableStateOf(true) }
    var loading by remember(sort) { mutableStateOf(false) }
    suspend fun load() {
        if (loading || !hasMore) return
        loading = true
        runCatching { api.browse(kind, sort, page) }.onSuccess { p ->
            val known = items.map { it.key }.toSet()
            items.addAll(p.items.filter { it.key !in known })
            hasMore = p.hasMore
            page++
        }.onFailure { if (it is kotlinx.coroutines.CancellationException) throw it; hasMore = false }
        loading = false
        // Ohne TMDB-Key bleibt „Beliebt“ leer – dann direkt die neuesten Filme zeigen
        if (sort == "popular" && items.isEmpty() && !hasMore) sort = "new"
    }
    var more by remember { mutableIntStateOf(0) }
    LaunchedEffect(sort, more) { load() }
    PosterGridScreen(
        header = { hf ->
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(24.dp)) {
                Text(if (kind == "movies") "Filme" else "Serien", style = MaterialTheme.typography.headlineSmall)
                ChipTabs(listOf("popular" to "Beliebt", "new" to "Neu in der Mediathek"), sort, hf) { sort = it }
            }
        },
        items = items,
        loading = loading,
        memory = memory,
        onOpen = onOpen,
        onNeedMore = { if (hasMore && !loading) more++ },
        contentFocus = contentFocus,
        empty = if (sort == "popular") "Für „Beliebt“ braucht Flimmer einen TMDB-Key" else "Nichts gefunden",
    )
}

@Composable
fun LibraryScreen(memory: FocusMemory, onOpen: (Title) -> Unit, contentFocus: FocusRequester) {
    val api = LocalContext.current.flimmer.api
    var type by rememberSaveableString("lib-type", "all")
    val items = remember(type) { mutableStateListOf<Title>() }
    var total by remember(type) { mutableIntStateOf(Int.MAX_VALUE) }
    var loading by remember(type) { mutableStateOf(false) }
    var configured by remember { mutableStateOf(true) }
    var more by remember { mutableIntStateOf(0) }
    LaunchedEffect(type, more) {
        if (loading || items.size >= total) return@LaunchedEffect
        loading = true
        runCatching { api.library(type, items.size) }.onSuccess {
            items.addAll(it.items); total = it.total ?: items.size; configured = it.configured != false
        }.onFailure { total = items.size }
        loading = false
    }
    PosterGridScreen(
        header = { hf ->
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(24.dp)) {
                Text("Bibliothek", style = MaterialTheme.typography.headlineSmall)
                ChipTabs(listOf("all" to "Alle", "movies" to "Filme", "series" to "Serien"), type, hf) { type = it }
            }
        },
        items = items,
        loading = loading,
        memory = memory,
        onOpen = onOpen,
        onNeedMore = { more++ },
        contentFocus = contentFocus,
        empty = if (configured) "Noch nichts in deiner Bibliothek" else "Jellyfin ist noch nicht verbunden",
    )
}

@Composable
fun LiveScreen(onPlay: (LiveChannel) -> Unit, contentFocus: FocusRequester) {
    val api = LocalContext.current.flimmer.api
    var channels by remember { mutableStateOf<List<LiveChannel>?>(null) }
    LaunchedEffect(Unit) { channels = runCatching { api.live() }.getOrDefault(emptyList()) }
    val colors = listOf(Color(0xFF1D4ED8), Color(0xFFEA580C), Color(0xFF059669), Color(0xFFC026D3), Color(0xFF0284C7), Color(0xFFD97706))
    Column(Modifier.fillMaxSize().background(FlimmerColors.Bg).padding(start = 48.dp, top = 36.dp, end = 48.dp)) {
        Text("Live-TV", style = MaterialTheme.typography.headlineLarge)
        Text("Die Livestreams der öffentlich-rechtlichen Sender", color = FlimmerColors.Muted, modifier = Modifier.padding(top = 4.dp, bottom = 24.dp))
        val list = channels ?: return@Column LoadingRow(5, wide = true)
        PivotScroll(0.1f) {
            LazyVerticalGrid(
                columns = GridCells.Fixed(4),
                horizontalArrangement = Arrangement.spacedBy(22.dp),
                verticalArrangement = Arrangement.spacedBy(22.dp),
                contentPadding = PaddingValues(top = 10.dp, bottom = 80.dp),
                modifier = Modifier.focusRestorer(),
            ) {
                items(list, key = { it.id }) { c ->
                    val color = colors[list.indexOf(c) % colors.size]
                    Card(
                        onClick = { onPlay(c) },
                        modifier = Modifier.aspectRatio(16f / 9f).then(if (c === list.first()) Modifier.focusRequester(contentFocus) else Modifier),
                        shape = CardDefaults.shape(CardShape),
                        scale = CardDefaults.scale(focusedScale = 1.08f),
                        border = cardBorder(),
                        glow = cardGlow(),
                        colors = CardDefaults.colors(containerColor = color),
                    ) {
                        Box(Modifier.fillMaxSize().background(androidx.compose.ui.graphics.Brush.linearGradient(listOf(color, color.copy(alpha = 0.55f)))), contentAlignment = Alignment.Center) {
                            Text(c.name, style = MaterialTheme.typography.headlineSmall, color = Color.White)
                            Box(Modifier.align(Alignment.TopStart).padding(8.dp)) { Badge("● LIVE", FlimmerColors.Red) }
                        }
                    }
                }
            }
        }
    }
    LaunchedEffect(channels) { if (!channels.isNullOrEmpty()) { delay(100); runCatching { contentFocus.requestFocus() } } }
}

@Composable
fun SearchScreen(memory: FocusMemory, onOpen: (Title) -> Unit, contentFocus: FocusRequester) {
    val api = LocalContext.current.flimmer.api
    var query by rememberSaveableString("search-q", "")
    var results by remember { mutableStateOf<List<Title>>(emptyList()) }
    var loading by remember { mutableStateOf(false) }
    val keyboard = LocalSoftwareKeyboardController.current
    LaunchedEffect(query) {
        if (query.trim().length < 2) { results = emptyList(); return@LaunchedEffect }
        delay(500)
        loading = true
        runCatching { api.search(query.trim()) }.onSuccess { results = it.library + it.mediathek }
        loading = false
    }
    var fieldFocused by remember { mutableStateOf(false) }
    val gridFocus = remember { FocusRequester() }
    PosterGridScreen(
        header = { _ ->
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(
                    Modifier
                        .width(620.dp)
                        .border(if (fieldFocused) 3.dp else 1.dp, if (fieldFocused) Color.White else Color(0xFF4B5563), RoundedCornerShape(50))
                        .background(Color(0x22FFFFFF), RoundedCornerShape(50))
                        .padding(horizontal = 22.dp, vertical = 12.dp),
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Default.Search, null, tint = FlimmerColors.Muted)
                        Spacer(Modifier.width(12.dp))
                        BasicTextField(
                            value = query,
                            onValueChange = { query = it },
                            singleLine = true,
                            textStyle = TextStyle(color = Color.White, fontSize = 20.sp),
                            cursorBrush = SolidColor(FlimmerColors.Accent),
                            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                            keyboardActions = KeyboardActions(onSearch = { keyboard?.hide() }),
                            modifier = Modifier.fillMaxWidth().focusRequester(contentFocus).onFocusChanged { fieldFocused = it.isFocused },
                            decorationBox = { inner ->
                                if (query.isEmpty()) Text("Filme, Serien und Sendungen suchen", color = FlimmerColors.Muted, fontSize = 20.sp)
                                inner()
                            },
                        )
                    }
                }
                if (loading) Text("  Suche …", color = FlimmerColors.Muted)
            }
        },
        items = results,
        loading = loading,
        memory = memory,
        onOpen = onOpen,
        onNeedMore = {},
        contentFocus = gridFocus,
        autoFocus = false,
        empty = if (query.length < 2) "OK drücken und lostippen – oder per Sprache über die Fernbedienung" else "Keine Treffer",
    )
}

@Composable
fun rememberSaveableString(key: String, initial: String): MutableState<String> =
    androidx.compose.runtime.saveable.rememberSaveable(key = key) { mutableStateOf(initial) }
