package de.inframax.flimmer.ui

import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import androidx.tv.material3.ExperimentalTvMaterial3Api
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Typography
import androidx.tv.material3.darkColorScheme

object FlimmerColors {
    val Bg = Color(0xFF0B1020)
    val Surface = Color(0xFF161D2F)
    val SurfaceHigh = Color(0xFF222B42)
    val Accent = Color(0xFF818CF8)
    val AccentStrong = Color(0xFF6366F1)
    val Purple = Color(0xFFA855F7)
    val Text = Color(0xFFF3F4F6)
    val Muted = Color(0xFF9CA3AF)
    val Green = Color(0xFF22C55E)
    val Red = Color(0xFFEF4444)
    val Amber = Color(0xFFFBBF24)
}

@OptIn(ExperimentalTvMaterial3Api::class)
@Composable
fun FlimmerTheme(content: @Composable () -> Unit) {
    val colors = darkColorScheme(
        primary = FlimmerColors.Accent,
        onPrimary = Color(0xFF0B1020),
        secondary = FlimmerColors.Purple,
        background = FlimmerColors.Bg,
        onBackground = FlimmerColors.Text,
        surface = FlimmerColors.Surface,
        onSurface = FlimmerColors.Text,
        surfaceVariant = FlimmerColors.SurfaceHigh,
        onSurfaceVariant = FlimmerColors.Muted,
        border = Color(0xFF374151),
    )
    val base = Typography()
    val typo = base.copy(
        displaySmall = base.displaySmall.copy(fontWeight = FontWeight.ExtraBold),
        headlineLarge = base.headlineLarge.copy(fontWeight = FontWeight.Bold),
        headlineSmall = base.headlineSmall.copy(fontWeight = FontWeight.Bold),
        titleLarge = TextStyle(fontSize = 22.sp, fontWeight = FontWeight.SemiBold),
        titleMedium = TextStyle(fontSize = 18.sp, fontWeight = FontWeight.SemiBold),
        bodyLarge = TextStyle(fontSize = 16.sp, lineHeight = 23.sp),
        bodyMedium = TextStyle(fontSize = 14.sp, lineHeight = 20.sp),
    )
    MaterialTheme(colorScheme = colors, typography = typo) {
        androidx.compose.runtime.CompositionLocalProvider(androidx.tv.material3.LocalContentColor provides FlimmerColors.Text, content = content)
    }
}
