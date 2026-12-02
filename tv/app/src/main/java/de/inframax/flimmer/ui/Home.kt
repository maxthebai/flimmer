@file:OptIn(ExperimentalTvMaterial3Api::class, ExperimentalComposeUiApi::class)

package de.inframax.flimmer.ui

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.runtime.*
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRestorer
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.tv.material3.ExperimentalTvMaterial3Api
import de.inframax.flimmer.data.Discover
import de.inframax.flimmer.data.Title
import de.inframax.flimmer.flimmer
import kotlinx.coroutines.delay

/** Shared state so focus returns to the card you came from. */
class FocusMemory {
    var key by mutableStateOf<String?>(null)
    var pending by mutableStateOf(false)
}

@Composable
fun rememberRestoreRequester(key: String, memory: FocusMemory): FocusRequester {
    val fr = remember { FocusRequester() }
    LaunchedEffect(memory.pending, key) {
        if (memory.pending && memory.key == key) {
            delay(60)
            runCatching { fr.requestFocus() }.onSuccess { memory.pending = false }
        }
    }
    return fr
}

@Composable
fun TitleRow(
    title: String,
    items: List<Title>,
    memory: FocusMemory,
    onOpen: (Title) -> Unit,
    onFocused: (Title) -> Unit,
    wide: Boolean = false,
    firstFocus: FocusRequester? = null,
) {
    Column(Modifier.fillMaxWidth()) {
        SectionTitle(title, Modifier.padding(start = 48.dp))
        PivotScroll(leading = 48.dp) {
            LazyRow(
                contentPadding = PaddingValues(horizontal = 48.dp, vertical = 12.dp),
                horizontalArrangement = Arrangement.spacedBy(16.dp),
                modifier = Modifier.focusRestorer(),
            ) {
                items(items, key = { it.key + (it.play ?: "") }) { t ->
                    val fr = rememberRestoreRequester(t.key, memory)
                    val extra = if (t === items.first()) firstFocus else null
                    if (wide) {
                        WideCard(
                            title = t.title,
                            subtitle = t.channel,
                            image = t.backdrop ?: t.poster,
                            channel = t.channel,
                            progress = t.progress?.fraction,
                            onClick = { memory.key = t.key; onOpen(t) },
                            onFocused = { onFocused(t) },
                            modifier = Modifier.focusRequester(fr),
                            focusRequester = extra,
                        )
                    } else {
                        PosterCard(t, onClick = { memory.key = t.key; onOpen(t) }, onFocused = onFocused, modifier = Modifier.focusRequester(fr), focusRequester = extra)
                    }
                }
            }
        }
    }
}

@Composable
fun HomeScreen(memory: FocusMemory, onOpen: (Title) -> Unit, onPlay: (Title) -> Unit, contentFocus: FocusRequester) {
    val api = LocalContext.current.flimmer.api
    var discover by remember { mutableStateOf<Discover?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    val rows = remember { mutableStateMapOf<String, List<Title>>() }
    var focused by remember { mutableStateOf<Title?>(null) }

    LaunchedEffect(Unit) {
        runCatching { api.discover() }.onSuccess { discover = it }.onFailure { error = it.message }
    }
    discover?.rows?.forEach { ref ->
        LaunchedEffect(ref.id) {
            if (rows[ref.id] == null) runCatching { api.row(ref.id) }.onSuccess { rows[ref.id] = it.items }.onFailure { rows[ref.id] = emptyList() }
        }
    }

    Box(Modifier.fillMaxSize()) {
        HeroBackdrop(focused)
        Column(Modifier.fillMaxSize()) {
            HeroInfo(focused, Modifier.padding(start = 48.dp, top = 30.dp).height(170.dp))
            val d = discover
            if (d == null) {
                if (error != null) CenterMessage("Server nicht erreichbar", error) else LoadingRow()
                return@Column
            }
            val listState = rememberLazyListState()
            var initialFocusDone by remember { mutableStateOf(false) }
            // focused row snaps to the top of this area, its title stays visible
            PivotScroll(leading = 34.dp) {
                LazyColumn(state = listState, contentPadding = PaddingValues(top = 4.dp, bottom = 300.dp), verticalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxSize()) {
                    var first = true
                    if (d.continueWatching.isNotEmpty()) {
                        val f = first; first = false
                        item("continue") {
                            TitleRow("Weiterschauen", d.continueWatching, memory, onOpen = onPlay, onFocused = { focused = it }, wide = true, firstFocus = if (f) contentFocus else null)
                        }
                    }
                    if (d.library.isNotEmpty()) {
                        val f = first; first = false
                        item("library") { TitleRow("Neu in deiner Bibliothek", d.library, memory, onOpen, { focused = it }, firstFocus = if (f) contentFocus else null) }
                    }
                    for (ref in d.rows) {
                        val items = rows[ref.id]
                        if (items != null && items.isEmpty()) continue
                        val f = first; first = false
                        item(ref.id) {
                            if (items == null) Column { SectionTitle(ref.title, Modifier.padding(start = 48.dp)); LoadingRow() }
                            else TitleRow(ref.title, items, memory, onOpen, { focused = it }, firstFocus = if (f) contentFocus else null)
                        }
                    }
                }
            }
            // focus the first card once content is there (or the remembered one after "back")
            LaunchedEffect(rows.size, d) {
                if (!initialFocusDone && (d.continueWatching.isNotEmpty() || d.library.isNotEmpty() || rows.values.any { it.isNotEmpty() })) {
                    delay(150)
                    if (memory.key != null) memory.pending = true else runCatching { contentFocus.requestFocus() }
                    initialFocusDone = true
                }
            }
        }
    }
}
