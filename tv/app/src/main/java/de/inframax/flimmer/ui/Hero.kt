@file:OptIn(ExperimentalTvMaterial3Api::class)

package de.inframax.flimmer.ui

import androidx.compose.animation.Crossfade
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Star
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.text.font.FontWeight
import androidx.tv.material3.*
import coil.compose.AsyncImage
import de.inframax.flimmer.data.Title

/** Full-screen backdrop of the focused title, faded into the background (Google TV style). */
@Composable
fun HeroBackdrop(t: Title?, modifier: Modifier = Modifier) {
    Box(modifier.fillMaxSize().background(FlimmerColors.Bg)) {
        Crossfade(targetState = t?.backdrop ?: t?.poster, animationSpec = tween(450), label = "hero") { url ->
            val req = rememberImage(url)
            if (req != null) {
                AsyncImage(
                    model = req,
                    contentDescription = null,
                    contentScale = ContentScale.Crop,
                    alignment = Alignment.TopEnd,
                    modifier = Modifier.fillMaxWidth(0.78f).fillMaxHeight(0.72f).align(Alignment.TopEnd),
                )
            }
        }
        // fade the image into the background
        Box(Modifier.fillMaxSize().background(Brush.horizontalGradient(0.22f to FlimmerColors.Bg, 0.62f to FlimmerColors.Bg.copy(alpha = 0.35f), 1f to Color.Transparent)))
        Box(Modifier.fillMaxSize().background(Brush.verticalGradient(0.35f to Color.Transparent, 0.7f to FlimmerColors.Bg)))
    }
}

/** Title, meta line and short description of the focused item. */
@Composable
fun HeroInfo(t: Title?, modifier: Modifier = Modifier) {
    Column(modifier.fillMaxWidth(0.55f)) {
        if (t == null) return
        Text(t.title, fontSize = 30.sp, fontWeight = FontWeight.ExtraBold, lineHeight = 34.sp, maxLines = 2, overflow = TextOverflow.Ellipsis, color = Color.White)
        Spacer(Modifier.height(6.dp))
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Badge(if (t.isSeries) "SERIE" else "FILM", if (t.isSeries) Color(0xE69333EA) else Color(0xE63B82F6))
            t.rating?.takeIf { it > 0 }?.let {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Default.Star, null, tint = FlimmerColors.Amber, modifier = Modifier.size(16.dp))
                    Text(" %.1f".format(it), color = FlimmerColors.Amber, fontSize = 14.sp)
                }
            }
            t.year?.let { Text("$it", fontSize = 14.sp, color = FlimmerColors.Muted) }
            if (t.isSeries) t.episodes?.let { Text("$it Folgen", fontSize = 14.sp, color = FlimmerColors.Muted) }
            else formatDuration(t.duration).takeIf { it.isNotEmpty() }?.let { Text(it, fontSize = 14.sp, color = FlimmerColors.Muted) }
            t.channel?.let { Text(it, fontSize = 14.sp, color = FlimmerColors.Muted) }
            if (t.inLibrary == true) Text("✓ In Bibliothek", fontSize = 14.sp, color = FlimmerColors.Green)
        }
        t.overview?.takeIf { it.isNotBlank() }?.let {
            Spacer(Modifier.height(8.dp))
            Text(it, fontSize = 14.sp, lineHeight = 20.sp, color = Color(0xFFD1D5DB), maxLines = 3, overflow = TextOverflow.Ellipsis)
        }
    }
}
