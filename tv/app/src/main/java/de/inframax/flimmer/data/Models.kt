package de.inframax.flimmer.data

import kotlinx.serialization.Serializable

@Serializable
data class Progress(val position: Double = 0.0, val duration: Double = 0.0) {
    val fraction: Float get() = if (duration > 0) (position / duration).toFloat().coerceIn(0f, 1f) else 0f
}

/** A poster/title as shown in rows and grids. */
@Serializable
data class Title(
    val key: String,
    val kind: String = "movie", // movie | series | library
    val source: String = "mediathek",
    val title: String = "",
    val year: Int? = null,
    val channel: String? = null,
    val topic: String? = null,
    val poster: String? = null,
    val backdrop: String? = null,
    val overview: String? = null,
    val rating: Double? = null,
    val duration: Double? = null,
    val episodes: Int? = null,
    val tmdbId: Int? = null,
    val tmdbType: String? = null,
    val inLibrary: Boolean? = null,
    val libraryType: String? = null,
    val progress: Progress? = null,
    /** only for "continue watching": play source like mvw:<id> / jf:<id> */
    val play: String? = null,
) {
    val isSeries: Boolean get() = kind == "series" || libraryType == "Series"
}

@Serializable data class RowRef(val id: String, val title: String)

@Serializable
data class Discover(
    val rows: List<RowRef> = emptyList(),
    @kotlinx.serialization.SerialName("continue") val continueWatching: List<Title> = emptyList(),
    val library: List<Title> = emptyList(),
    val tmdb: Boolean = false,
    val jellyfin: Boolean = false,
)

@Serializable data class Row(val id: String, val title: String, val items: List<Title> = emptyList())
@Serializable data class Page(val items: List<Title> = emptyList(), val hasMore: Boolean = false, val total: Int? = null, val configured: Boolean? = null)
@Serializable data class SearchResult(val mediathek: List<Title> = emptyList(), val library: List<Title> = emptyList())

@Serializable data class CastMember(val name: String, val character: String? = null, val profile: String? = null)

@Serializable
data class Tmdb(
    val id: Int? = null,
    val title: String? = null,
    val year: Int? = null,
    val overview: String? = null,
    val poster: String? = null,
    val backdrop: String? = null,
    val rating: Double? = null,
    val genres: List<String> = emptyList(),
    val runtime: Int? = null,
    val tagline: String? = null,
    val director: String? = null,
    val cast: List<CastMember> = emptyList(),
)

@Serializable data class Entry(val id: String, val website: String? = null, val hasSubtitle: Boolean = false, val description: String? = null, val timestamp: Long? = null, val duration: Double? = null)
@Serializable data class Variant(val id: String, val variant: String, val label: String)
@Serializable data class DownloadState(val id: Int, val status: String, val bytes: Long = 0, val total: Long = 0)

@Serializable
data class Episode(
    val id: String,
    val title: String = "",
    val season: Int = 0,
    val episode: Int? = null,
    val duration: Double = 0.0,
    val timestamp: Long? = null,
    val description: String = "",
    val inLibrary: Boolean? = null,
    val progress: Progress? = null,
    val thumb: String? = null,
)

@Serializable
data class Detail(
    val key: String,
    val kind: String = "movie",
    val source: String = "mediathek",
    val title: String = "",
    val year: Int? = null,
    val channel: String? = null,
    val topic: String? = null,
    val poster: String? = null,
    val backdrop: String? = null,
    val overview: String? = null,
    val rating: Double? = null,
    val duration: Double? = null,
    val tmdbId: Int? = null,
    val tmdbType: String? = null,
    val inLibrary: Boolean? = null,
    val libraryType: String? = null,
    val jfId: String? = null,
    val genres: List<String> = emptyList(),
    val tmdb: Tmdb? = null,
    val entry: Entry? = null,
    val variants: List<Variant> = emptyList(),
    val download: DownloadState? = null,
    val progress: Progress? = null,
    val episodes: List<Episode> = emptyList(),
    val seasons: List<Int> = emptyList(),
) {
    val isSeries: Boolean get() = kind == "series" || libraryType == "Series"
    val isLibrary: Boolean get() = source == "library"
    val displayTitle: String get() = tmdb?.title ?: title
    val displayPoster: String? get() = tmdb?.poster ?: poster
    val displayBackdrop: String? get() = tmdb?.backdrop ?: backdrop
    val displayOverview: String? get() = tmdb?.overview?.takeIf { it.isNotBlank() } ?: overview ?: entry?.description
}

@Serializable data class SubtitleTrack(val label: String, val lang: String = "de", val url: String)
@Serializable data class Qualities(val hd: String? = null, val sd: String? = null, val low: String? = null)

@Serializable
data class PlayInfo(
    val title: String = "",
    val url: String,
    val type: String = "mp4",
    val subtitles: List<SubtitleTrack> = emptyList(),
    val startAt: Double = 0.0,
    val duration: Double? = null,
    val progressKey: String = "",
    val qualities: Qualities? = null,
    val localJfId: String? = null,
    val jfId: String? = null,
    val backdrop: String? = null,
    val live: Boolean = false,
)

@Serializable data class LiveChannel(val id: String, val name: String, val url: String = "", val logo: String? = null)

@Serializable
data class DownloadItem(
    val id: Int,
    @kotlinx.serialization.SerialName("title_key") val titleKey: String = "",
    @kotlinx.serialization.SerialName("mvw_id") val mvwId: String = "",
    val kind: String = "movie",
    val label: String = "",
    val status: String = "queued",
    val bytes: Long = 0,
    val total: Long = 0,
    val error: String? = null,
    val meta: DownloadMeta = DownloadMeta(),
)

@Serializable data class DownloadMeta(val poster: String? = null, val backdrop: String? = null, val channel: String? = null)
@Serializable data class AuthStatus(val required: Boolean = false, val loggedIn: Boolean = true)
@Serializable data class Subscription(val id: Int, @kotlinx.serialization.SerialName("title_key") val titleKey: String = "")
