@file:OptIn(ExperimentalTvMaterial3Api::class, ExperimentalComposeUiApi::class)

package de.inframax.flimmer.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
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
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.*
import de.inframax.flimmer.Prefs
import de.inframax.flimmer.data.DownloadItem
import de.inframax.flimmer.flimmer
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

@Composable
fun DownloadsScreen(contentFocus: FocusRequester, onOpenKey: (String) -> Unit) {
    val api = LocalContext.current.flimmer.api
    var items by remember { mutableStateOf<List<DownloadItem>?>(null) }
    LaunchedEffect(Unit) {
        while (true) {
            items = runCatching { api.downloads() }.getOrDefault(items ?: emptyList())
            delay(if (items.orEmpty().any { it.status == "downloading" || it.status == "queued" }) 2000 else 8000)
        }
    }
    Column(Modifier.fillMaxSize().background(FlimmerColors.Bg).padding(start = 48.dp, top = 36.dp, end = 48.dp)) {
        Text("Downloads", style = MaterialTheme.typography.headlineLarge)
        Text("Heruntergeladene Sendungen bleiben in deiner Bibliothek – auch nach der Depublizierung.", color = FlimmerColors.Muted, modifier = Modifier.padding(top = 4.dp, bottom = 20.dp))
        val list = items ?: return@Column
        if (list.isEmpty()) return@Column CenterMessage("Noch keine Downloads", "Öffne einen Film und wähle „Herunterladen“.")
        PivotScroll(0.15f) {
            LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp), contentPadding = PaddingValues(bottom = 60.dp), modifier = Modifier.focusRestorer()) {
                items(list, key = { it.id }) { d ->
                    val pct = if (d.total > 0) (d.bytes.toFloat() / d.total) else 0f
                    Surface(
                        onClick = { onOpenKey(d.titleKey) },
                        modifier = Modifier.fillMaxWidth(0.8f).then(if (d === list.first()) Modifier.focusRequester(contentFocus) else Modifier),
                        shape = ClickableSurfaceDefaults.shape(RoundedCornerShape(14.dp)),
                        scale = ClickableSurfaceDefaults.scale(focusedScale = 1.02f),
                        colors = ClickableSurfaceDefaults.colors(containerColor = FlimmerColors.Surface, focusedContainerColor = FlimmerColors.SurfaceHigh, contentColor = FlimmerColors.Text, focusedContentColor = Color.White),
                        border = ClickableSurfaceDefaults.border(focusedBorder = Border(androidx.compose.foundation.BorderStroke(3.dp, Color.White), shape = RoundedCornerShape(14.dp))),
                    ) {
                        Row(Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                            Art(d.meta.backdrop ?: d.meta.poster, d.label, d.meta.channel, Modifier.width(150.dp).aspectRatio(16f / 9f).clip(RoundedCornerShape(8.dp)))
                            Spacer(Modifier.width(18.dp))
                            Column(Modifier.weight(1f)) {
                                Text(d.label, style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                val (txt, col) = when (d.status) {
                                    "done" -> "Fertig" to FlimmerColors.Green
                                    "downloading" -> "Lädt ${(pct * 100).toInt()} %" to FlimmerColors.Accent
                                    "queued" -> "Wartet" to FlimmerColors.Muted
                                    "error" -> "Fehler: ${d.error ?: ""}" to FlimmerColors.Red
                                    else -> "Abgebrochen" to FlimmerColors.Muted
                                }
                                Text(txt, color = col, style = MaterialTheme.typography.bodyMedium, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 4.dp))
                                if (d.status == "downloading") {
                                    Spacer(Modifier.height(8.dp))
                                    Box(Modifier.fillMaxWidth().height(6.dp).clip(RoundedCornerShape(3.dp)).background(Color(0x33FFFFFF))) {
                                        Box(Modifier.fillMaxWidth(pct).fillMaxHeight().background(FlimmerColors.Accent))
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    LaunchedEffect(items?.isNotEmpty()) { if (items?.isNotEmpty() == true) { delay(100); runCatching { contentFocus.requestFocus() } } }
}

@Composable
fun SettingsScreen(contentFocus: FocusRequester, onChangeServer: () -> Unit) {
    val ctx = LocalContext.current
    var quality by remember { mutableStateOf(Prefs.quality(ctx)) }
    val version = remember { runCatching { ctx.packageManager.getPackageInfo(ctx.packageName, 0).versionName }.getOrNull() ?: "?" }
    Column(Modifier.fillMaxSize().background(FlimmerColors.Bg).padding(start = 48.dp, top = 36.dp, end = 48.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        Text("Einstellungen", style = MaterialTheme.typography.headlineLarge)
        Spacer(Modifier.height(8.dp))
        Text("Server", style = MaterialTheme.typography.titleLarge)
        Text(Prefs.serverUrl(ctx) ?: "–", color = FlimmerColors.Muted)
        ActionButton("Server-Adresse ändern", Icons.Default.Dns, onChangeServer, modifier = Modifier.focusRequester(contentFocus))
        Spacer(Modifier.height(10.dp))
        Text("Streaming-Qualität (Mediathek)", style = MaterialTheme.typography.titleLarge)
        ChipTabs(listOf("hd" to "HD", "sd" to "SD", "low" to "Niedrig – für langsames WLAN"), quality, null) { quality = it; Prefs.setQuality(ctx, it) }
        Spacer(Modifier.height(10.dp))
        Text("Flimmer TV $version", color = FlimmerColors.Muted)
        Text("Fernbedienung im Player: OK = Pause · ◀ ▶ = spulen (halten = schneller) · ▲ = Optionen · ▼ = Untertitel · Zurück = beenden", color = FlimmerColors.Muted, style = MaterialTheme.typography.bodyMedium)
        Text("Weitere Einstellungen (Jellyfin, TMDB, ARM …) machst du in der Web-App.", color = FlimmerColors.Muted, style = MaterialTheme.typography.bodyMedium)
    }
    LaunchedEffect(Unit) { delay(100); runCatching { contentFocus.requestFocus() } }
}

@Composable
fun TvTextField(value: String, onValue: (String) -> Unit, placeholder: String, modifier: Modifier = Modifier, password: Boolean = false, onDone: () -> Unit = {}, focusRequester: FocusRequester? = null) {
    var focused by remember { mutableStateOf(false) }
    Box(
        modifier
            .border(if (focused) 3.dp else 1.dp, if (focused) Color.White else Color(0xFF4B5563), RoundedCornerShape(14.dp))
            .background(Color(0x22FFFFFF), RoundedCornerShape(14.dp))
            .padding(horizontal = 20.dp, vertical = 14.dp),
    ) {
        BasicTextField(
            value = value,
            onValueChange = onValue,
            singleLine = true,
            textStyle = TextStyle(color = Color.White, fontSize = 22.sp),
            cursorBrush = SolidColor(FlimmerColors.Accent),
            visualTransformation = if (password) PasswordVisualTransformation() else VisualTransformation.None,
            keyboardOptions = KeyboardOptions(keyboardType = if (password) KeyboardType.Password else KeyboardType.Uri, imeAction = ImeAction.Done),
            keyboardActions = KeyboardActions(onDone = { onDone() }),
            modifier = Modifier.fillMaxWidth().onFocusChanged { focused = it.isFocused }.then(if (focusRequester != null) Modifier.focusRequester(focusRequester) else Modifier),
            decorationBox = { inner -> if (value.isEmpty()) Text(placeholder, color = FlimmerColors.Muted, fontSize = 22.sp); inner() },
        )
    }
}

/** First start: server address and (if the server has a password) login. */
@Composable
fun SetupScreen(onReady: () -> Unit) {
    val ctx = LocalContext.current
    val api = ctx.flimmer.api
    val scope = rememberCoroutineScope()
    var url by remember { mutableStateOf(Prefs.serverUrl(ctx) ?: Prefs.DEFAULT_URL) }
    var password by remember { mutableStateOf("") }
    var needLogin by remember { mutableStateOf(false) }
    var status by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    val buttonFocus = remember { FocusRequester() }
    val pwFocus = remember { FocusRequester() }

    fun connect() = scope.launch {
        busy = true
        status = "Verbinde …"
        val u = Prefs.normalize(url)
        if (!api.health(u)) {
            status = "Keine Verbindung zu $u – läuft Flimmer und stimmt die Adresse?"
            busy = false
            return@launch
        }
        api.baseUrl = u
        Prefs.setServerUrl(ctx, u)
        api.invalidate()
        val auth = runCatching { api.authStatus() }.getOrNull()
        if (auth != null && auth.required && !auth.loggedIn) {
            if (!needLogin || password.isEmpty()) {
                needLogin = true
                status = "Dieser Server hat ein Passwort."
                busy = false
                delay(100); runCatching { pwFocus.requestFocus() }
                return@launch
            }
            val ok = runCatching { api.login(password) }.isSuccess
            if (!ok) { status = "Falsches Passwort"; busy = false; return@launch }
        }
        busy = false
        onReady()
    }

    Box(Modifier.fillMaxSize().background(FlimmerColors.Bg), contentAlignment = Alignment.Center) {
        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(16.dp), modifier = Modifier.width(640.dp)) {
            androidx.compose.foundation.Image(androidx.compose.ui.res.painterResource(de.inframax.flimmer.R.drawable.ic_logo), null, Modifier.size(88.dp))
            Text("Flimmer", style = MaterialTheme.typography.displaySmall)
            Text("Adresse deines Flimmer-Servers", color = FlimmerColors.Muted)
            TvTextField(url, { url = it }, "192.168.10.222:8080", Modifier.fillMaxWidth(), onDone = { runCatching { buttonFocus.requestFocus() } })
            if (needLogin) TvTextField(password, { password = it }, "Passwort", Modifier.fillMaxWidth(), password = true, onDone = { connect() }, focusRequester = pwFocus)
            ActionButton(if (needLogin) "Anmelden" else "Verbinden", Icons.Default.Login, { connect() }, primary = true, enabled = !busy, modifier = Modifier.focusRequester(buttonFocus))
            status?.let { Text(it, color = if (it.startsWith("Verbinde")) FlimmerColors.Muted else Color(0xFFFCA5A5)) }
        }
    }
    LaunchedEffect(Unit) { delay(150); runCatching { buttonFocus.requestFocus() } }
}
