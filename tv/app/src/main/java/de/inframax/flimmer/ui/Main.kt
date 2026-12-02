@file:OptIn(ExperimentalTvMaterial3Api::class)

package de.inframax.flimmer.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.dp
import androidx.tv.material3.*
import de.inframax.flimmer.R
import de.inframax.flimmer.data.LiveChannel
import de.inframax.flimmer.data.Title
import kotlinx.coroutines.delay

enum class Section(val label: String, val icon: ImageVector) {
    Search("Suche", Icons.Default.Search),
    Home("Start", Icons.Default.Home),
    Movies("Filme", Icons.Default.Movie),
    Series("Serien", Icons.Default.Tv),
    Live("Live-TV", Icons.Default.LiveTv),
    Library("Bibliothek", Icons.Default.VideoLibrary),
    Downloads("Downloads", Icons.Default.Download),
    Settings("Einstellungen", Icons.Default.Settings),
}

@Composable
fun MainScreen(
    onOpen: (Title) -> Unit,
    onOpenKey: (String) -> Unit,
    onPlayTitle: (Title) -> Unit,
    onPlayLive: (LiveChannel) -> Unit,
    onChangeServer: () -> Unit,
    memories: Map<Section, FocusMemory>,
) {
    var section by rememberSaveable { mutableStateOf(Section.Home) }
    val drawerState = rememberDrawerState(DrawerValue.Closed)
    val itemFocus = remember { Section.entries.associateWith { FocusRequester() } }
    val contentFocus = remember(section) { FocusRequester() }

    BackHandler(enabled = drawerState.currentValue == DrawerValue.Closed) {
        // first "back" goes to the menu, the second one leaves the app
        drawerState.setValue(DrawerValue.Open)
        runCatching { itemFocus.getValue(section).requestFocus() }
    }

    ModalNavigationDrawer(
        drawerState = drawerState,
        scrimBrush = Brush.horizontalGradient(listOf(Color(0xF00B1020), Color(0x990B1020), Color.Transparent)),
        drawerContent = { value ->
            Column(
                Modifier.fillMaxHeight().background(if (value == DrawerValue.Open) Color.Transparent else Color(0xCC0B1020)).padding(horizontal = 10.dp, vertical = 20.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                Row(Modifier.padding(start = 8.dp, bottom = 18.dp), verticalAlignment = Alignment.CenterVertically) {
                    Image(painterResource(R.drawable.ic_logo), null, Modifier.size(34.dp))
                    if (value == DrawerValue.Open) Text("  Flimmer", style = MaterialTheme.typography.headlineSmall, color = Color.White)
                }
                for (s in Section.entries) {
                    if (s == Section.Settings) Spacer(Modifier.weight(1f))
                    NavigationDrawerItem(
                        selected = section == s,
                        onClick = {
                            section = s
                            drawerState.setValue(DrawerValue.Closed)
                        },
                        leadingContent = { Icon(s.icon, null) },
                        modifier = Modifier.focusRequester(itemFocus.getValue(s)),
                        colors = NavigationDrawerItemDefaults.colors(
                            focusedContainerColor = Color.White,
                            focusedContentColor = FlimmerColors.Bg,
                            selectedContainerColor = FlimmerColors.AccentStrong.copy(alpha = 0.35f),
                            selectedContentColor = Color.White,
                        ),
                    ) { Text(s.label) }
                }
            }
        },
    ) {
        Box(Modifier.fillMaxSize().padding(start = 76.dp).background(FlimmerColors.Bg)) {
            val memory = memories.getValue(section)
            when (section) {
                Section.Home -> HomeScreen(memory, onOpen, onPlayTitle, contentFocus)
                Section.Movies -> BrowseScreen("movies", memory, onOpen, contentFocus)
                Section.Series -> BrowseScreen("series", memory, onOpen, contentFocus)
                Section.Live -> LiveScreen(onPlayLive, contentFocus)
                Section.Library -> LibraryScreen(memory, onOpen, contentFocus)
                Section.Search -> SearchScreen(memory, onOpen, contentFocus)
                Section.Downloads -> DownloadsScreen(contentFocus, onOpenKey)
                Section.Settings -> SettingsScreen(contentFocus, onChangeServer)
            }
        }
    }

    // after switching sections, put focus into the content
    LaunchedEffect(section) {
        delay(350)
        if (drawerState.currentValue == DrawerValue.Closed) runCatching { contentFocus.requestFocus() }
    }
}
