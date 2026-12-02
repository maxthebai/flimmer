@file:OptIn(ExperimentalTvMaterial3Api::class, ExperimentalFoundationApi::class)

package de.inframax.flimmer.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.BringIntoViewSpec
import androidx.compose.foundation.gestures.LocalBringIntoViewSpec
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.*
import coil.compose.AsyncImage
import coil.request.ImageRequest
import de.inframax.flimmer.data.Title
import de.inframax.flimmer.flimmer
import kotlin.math.abs

/**
 * Google-TV-like "pivot" scrolling: the focused item is kept at a fixed position
 * ([parentFraction] of the container) instead of scrolling the page freely.
 */
@Composable
fun PivotScroll(parentFraction: Float = 0f, leading: Dp = 0.dp, content: @Composable () -> Unit) {
    val leadPx = with(androidx.compose.ui.platform.LocalDensity.current) { leading.toPx() }
    val spec = remember(parentFraction, leadPx) {
        object : BringIntoViewSpec {
            override fun calculateScrollDistance(offset: Float, size: Float, containerSize: Float): Float {
                val childSmaller = abs(size) <= containerSize
                val initialTarget = parentFraction * containerSize + leadPx
                val space = containerSize - initialTarget
                val target = if (childSmaller && space < size) containerSize - size else initialTarget
                return offset - target
            }
        }
    }
    CompositionLocalProvider(LocalBringIntoViewSpec provides spec, content = content)
}

@Composable
fun rememberImage(url: String?): ImageRequest? {
    val ctx = LocalContext.current
    val api = ctx.flimmer.api
    return remember(url) { api.abs(url)?.let { ImageRequest.Builder(ctx).data(it).crossfade(true).build() } }
}

private val gradients = listOf(
    listOf(Color(0xFF4338CA), Color(0xFF581C87)),
    listOf(Color(0xFF0369A1), Color(0xFF3730A3)),
    listOf(Color(0xFFBE123C), Color(0xFF581C87)),
    listOf(Color(0xFF047857), Color(0xFF115E59)),
    listOf(Color(0xFFB45309), Color(0xFF7C2D12)),
    listOf(Color(0xFFA21CAF), Color(0xFF831843)),
)

@Composable
fun PlaceholderArt(title: String, channel: String?, modifier: Modifier = Modifier, showTitle: Boolean = true) {
    val g = gradients[abs(title.hashCode()) % gradients.size]
    Box(modifier.background(Brush.linearGradient(g)).padding(10.dp), contentAlignment = if (showTitle) Alignment.BottomStart else Alignment.Center) {
        if (!showTitle) {
            Text((channel ?: "Flimmer").uppercase(), fontSize = 13.sp, fontWeight = FontWeight.ExtraBold, color = Color.White.copy(alpha = 0.55f))
            return@Box
        }
        Column {
            Text(title, fontSize = 13.sp, lineHeight = 16.sp, fontWeight = FontWeight.Bold, color = Color.White, maxLines = 4, overflow = TextOverflow.Ellipsis)
            if (channel != null) Text(channel.uppercase(), fontSize = 9.sp, color = Color.White.copy(alpha = 0.7f), fontWeight = FontWeight.Bold)
        }
    }
}

@Composable
fun Art(url: String?, fallbackTitle: String, channel: String?, modifier: Modifier = Modifier, overlayTitle: Boolean = false, placeholderTitle: Boolean = true) {
    val req = rememberImage(url)
    var failed by remember(url) { mutableStateOf(false) }
    Box(modifier) {
        if (req == null || failed) {
            PlaceholderArt(fallbackTitle, channel, Modifier.fillMaxSize(), showTitle = placeholderTitle)
        } else {
            AsyncImage(model = req, contentDescription = null, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize(), onError = { failed = true })
            if (overlayTitle) {
                Box(Modifier.fillMaxSize().background(Brush.verticalGradient(listOf(Color.Transparent, Color(0xE6000000)), startY = 120f)))
                Column(Modifier.align(Alignment.BottomStart).padding(10.dp)) {
                    Text(fallbackTitle, fontSize = 13.sp, lineHeight = 16.sp, fontWeight = FontWeight.Bold, color = Color.White, maxLines = 3, overflow = TextOverflow.Ellipsis)
                    if (channel != null) Text(channel.uppercase(), fontSize = 9.sp, color = Color.White.copy(alpha = 0.7f), fontWeight = FontWeight.Bold)
                }
            }
        }
    }
}

val CardShape = RoundedCornerShape(10.dp)
val PosterWidth = 112.dp
val WideWidth = 212.dp

@Composable
fun cardBorder() = CardDefaults.border(
    focusedBorder = Border(BorderStroke(3.dp, Color.White), shape = CardShape),
)

@Composable
fun cardGlow() = CardDefaults.glow(focusedGlow = Glow(elevationColor = FlimmerColors.AccentStrong.copy(alpha = 0.6f), elevation = 16.dp))

/** Poster card (2:3). */
@Composable
fun PosterCard(
    t: Title,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    width: Dp = PosterWidth,
    onFocused: (Title) -> Unit = {},
    focusRequester: FocusRequester? = null,
    onLongClick: (() -> Unit)? = null,
) {
    Card(
        onClick = onClick,
        onLongClick = onLongClick,
        modifier = modifier
            .width(width)
            .aspectRatio(2f / 3f)
            .then(if (focusRequester != null) Modifier.focusRequester(focusRequester) else Modifier)
            .onFocusChanged { if (it.isFocused) onFocused(t) },
        shape = CardDefaults.shape(CardShape),
        scale = CardDefaults.scale(focusedScale = 1.1f),
        border = cardBorder(),
        glow = cardGlow(),
        colors = CardDefaults.colors(containerColor = FlimmerColors.Surface),
    ) {
        Box(Modifier.fillMaxSize()) {
            val usePoster = t.poster != null
            Art(if (usePoster) t.poster else t.backdrop, t.title, t.channel, Modifier.fillMaxSize(), overlayTitle = !usePoster)
            Row(Modifier.fillMaxWidth().padding(6.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                Badge(if (t.isSeries) "SERIE" else "FILM", if (t.isSeries) Color(0xE69333EA) else Color(0xE63B82F6))
                if (t.inLibrary == true) CheckDot()
            }
            t.progress?.let { ProgressLine(it.fraction, Modifier.align(Alignment.BottomCenter)) }
        }
    }
}

/** Wide 16:9 card (continue watching, episodes, live channels). */
@Composable
fun WideCard(
    title: String,
    subtitle: String?,
    image: String?,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    width: Dp = WideWidth,
    progress: Float? = null,
    badge: (@Composable () -> Unit)? = null,
    onFocused: () -> Unit = {},
    onLongClick: (() -> Unit)? = null,
    focusRequester: FocusRequester? = null,
    channel: String? = null,
) {
    Column(modifier.width(width)) {
        Card(
            onClick = onClick,
            onLongClick = onLongClick,
            modifier = Modifier
                .fillMaxWidth()
                .aspectRatio(16f / 9f)
                .then(if (focusRequester != null) Modifier.focusRequester(focusRequester) else Modifier)
                .onFocusChanged { if (it.isFocused) onFocused() },
            shape = CardDefaults.shape(CardShape),
            scale = CardDefaults.scale(focusedScale = 1.06f),
            border = cardBorder(),
            glow = cardGlow(),
            colors = CardDefaults.colors(containerColor = FlimmerColors.Surface),
        ) {
            Box(Modifier.fillMaxSize()) {
                Art(image, title, channel, Modifier.fillMaxSize(), placeholderTitle = false)
                if (badge != null) Box(Modifier.padding(6.dp)) { badge() }
                if (progress != null && progress > 0f) ProgressLine(progress, Modifier.align(Alignment.BottomCenter))
            }
        }
        Spacer(Modifier.height(8.dp))
        Text(title, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis, color = FlimmerColors.Text)
        if (!subtitle.isNullOrEmpty()) Text(subtitle, fontSize = 12.sp, color = FlimmerColors.Muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
fun Badge(text: String, color: Color) {
    Text(
        text,
        fontSize = 9.sp,
        fontWeight = FontWeight.Bold,
        color = Color.White,
        modifier = Modifier.clip(RoundedCornerShape(50)).background(color).padding(horizontal = 7.dp, vertical = 2.dp),
    )
}

@Composable
fun CheckDot() {
    Box(Modifier.size(20.dp).clip(CircleShape).background(FlimmerColors.Green), contentAlignment = Alignment.Center) {
        Icon(Icons.Default.Check, null, tint = Color.White, modifier = Modifier.size(14.dp))
    }
}

@Composable
fun ProgressLine(fraction: Float, modifier: Modifier = Modifier) {
    Box(modifier.fillMaxWidth().height(4.dp).background(Color(0x99000000))) {
        Box(Modifier.fillMaxWidth(fraction.coerceIn(0f, 1f)).fillMaxHeight().background(FlimmerColors.Accent))
    }
}

@Composable
fun SectionTitle(text: String, modifier: Modifier = Modifier) {
    Text(text, fontSize = 17.sp, fontWeight = FontWeight.SemiBold, color = FlimmerColors.Text, modifier = modifier.padding(bottom = 2.dp))
}

@Composable
fun LoadingRow(count: Int = 7, wide: Boolean = false) {
    Row(horizontalArrangement = Arrangement.spacedBy(18.dp), modifier = Modifier.padding(horizontal = 48.dp)) {
        repeat(count) {
            Box(
                Modifier
                    .width(if (wide) WideWidth else PosterWidth)
                    .aspectRatio(if (wide) 16f / 9f else 2f / 3f)
                    .clip(CardShape)
                    .background(FlimmerColors.Surface),
            )
        }
    }
}

@Composable
fun CenterMessage(text: String, sub: String? = null) {
    Column(Modifier.fillMaxSize(), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
        Text(text, style = MaterialTheme.typography.headlineSmall, color = FlimmerColors.Text)
        if (sub != null) Text(sub, style = MaterialTheme.typography.bodyLarge, color = FlimmerColors.Muted, modifier = Modifier.padding(top = 8.dp))
    }
}

/** Primary/secondary pill buttons for the detail page. */
@Composable
fun ActionButton(
    text: String,
    icon: androidx.compose.ui.graphics.vector.ImageVector?,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    primary: Boolean = false,
    enabled: Boolean = true,
    tint: Color? = null,
) {
    Button(
        onClick = onClick,
        enabled = enabled,
        modifier = modifier,
        scale = ButtonDefaults.scale(focusedScale = 1.06f),
        colors = if (primary) ButtonDefaults.colors(
            containerColor = FlimmerColors.AccentStrong,
            contentColor = Color.White,
            focusedContainerColor = Color.White,
            focusedContentColor = FlimmerColors.Bg,
        ) else ButtonDefaults.colors(
            containerColor = Color(0x33FFFFFF),
            contentColor = tint ?: Color.White,
            focusedContainerColor = Color.White,
            focusedContentColor = FlimmerColors.Bg,
            disabledContainerColor = Color(0x22FFFFFF),
            disabledContentColor = tint ?: FlimmerColors.Muted,
        ),
        contentPadding = PaddingValues(horizontal = 22.dp, vertical = 10.dp),
    ) {
        if (icon != null) {
            Icon(icon, null, modifier = Modifier.size(20.dp))
            Spacer(Modifier.width(8.dp))
        }
        Text(text, style = MaterialTheme.typography.titleMedium)
    }
}

val PlayIcon = Icons.Default.PlayArrow

fun formatDuration(sec: Double?): String {
    if (sec == null || sec <= 0) return ""
    val h = (sec / 3600).toInt()
    val m = ((sec % 3600) / 60).toInt()
    return if (h > 0) "$h Std. $m Min." else "$m Min."
}

fun formatClock(sec: Double): String {
    if (sec <= 0 || sec.isNaN()) return "0:00"
    val s = sec.toLong()
    val h = s / 3600
    val m = (s % 3600) / 60
    val ss = s % 60
    return if (h > 0) "%d:%02d:%02d".format(h, m, ss) else "%d:%02d".format(m, ss)
}
