# Flimmer

Eine selbst gehostete Streaming-App im Stil von Jellyseerr. Sie bringt die Mediatheken von ARD, ZDF, arte & Co., deine Jellyfin-Bibliothek und deine Rips von der Automatic Ripping Machine (ARM) zusammen. Jellyfin läuft dabei nur im Hintergrund, angeschaut wird alles direkt in Flimmer.


## Was Flimmer kann

| Bereich | Funktion |
|---|---|
| **Entdecken** | Poster-Reihen wie bei Jellyseerr: neue Spielfilme, Serien, Krimis, arte Kino, Dokus, Tatort, Kinder, Weiterschauen und "Neu in deiner Bibliothek" |
| **Mediathek** | Quelle ist [MediathekViewWeb](https://mediathekviewweb.de). Pro Titel kannst du **streamen** (direkt vom Sender-CDN, ohne Umweg über deinen Server) oder **herunterladen** (in die Jellyfin-Bibliothek, mit NFO, Poster und Untertiteln). Es gibt Fassungen wie Originalton oder Audiodeskription, ganze Staffeln lassen sich auf einmal herunterladen |
| **Bibliothek** | Alles aus Jellyfin. Gespielt wird über einen eigenen Player mit HLS. Jellyfin transkodiert nur, wenn es nötig ist (z. B. MPEG-2 von DVD-Rips). Der API-Key bleibt dabei auf dem Server |
| **ARM & Import** | Zeigt den Rip-Fortschritt live an, erkennt fertige Rips automatisch und gleicht sie mit TMDB ab. Danach legt Flimmer sie als `Filme/Titel (Jahr) [tmdbid-…]/` mit Poster und Fanart ab. Bei unklaren Treffern fragt Flimmer erst nach |
| **Upload** | Videos per Drag & Drop hochladen. Flimmer erkennt den Titel aus dem Dateinamen und ordnet ihn zu |
| **Bücherei** | DVD-Suche im WebOPAC der Stadtbücherei Langenau und eine Merkliste. Gerippte Titel werden beim Import automatisch abgehakt |
| **Weiterschauen** | Der Fortschritt wird für Mediathek und Bibliothek gespeichert und an Jellyfin gemeldet |
| **Abos** | Du abonnierst eine Serie, und neue Folgen werden automatisch heruntergeladen (wie Sonarr). Die Abos verwaltest du unter Downloads |
| **Live-TV** | Livestreams von Das Erste, ZDF, arte, 3sat, KiKA, tagesschau24 und mehr. Die Senderliste kannst du anpassen |
| **Benachrichtigungen** | Push über ntfy, Gotify oder einen Webhook (z. B. Home Assistant), wenn ein Download fertig ist, ein Rip importiert wurde, ein Rip auf deine Zuordnung wartet, es neue Abo-Folgen gibt oder ein Fehler auftritt |
| **Speicherorte** | Mehrere Festplatten (z. B. SD-Karte und USB), wählbar pro Serie, pro Film und beim Import, jeweils mit Anzeige des freien Platzes |
| **System** | Zeigt den freien Speicherplatz an. Ein Datenbank-Backup lädst du mit einem Klick herunter. Und "Überrasch mich" schlägt dir einen zufälligen Film vor |
| **PWA** | Lässt sich auf dem Handy-Homescreen ablegen, die Oberfläche ist für Mobilgeräte optimiert |

## Schnellstart (Raspberry Pi 5 oder x86)

```bash
git clone https://github.com/maxthebai/flimmer.git && cd flimmer
cp .env.example .env        # Passwort & Pfade anpassen
docker compose up -d --build
```

1. **Jellyfin einrichten:** Öffne `http://<server>:8096` und lege einen Admin-Benutzer an. Die Bibliotheken überspringst du, die erstellt Flimmer. Danach gehst du in Jellyfin auf **Dashboard → API-Schlüssel → +** und legst einen Schlüssel namens "Flimmer" an.
2. **Flimmer öffnen:** Unter `http://<server>:8080` gehst du in die **Einstellungen**, trägst den Jellyfin-Key ein und klickst auf "Bibliotheken anlegen".
3. **TMDB-Key** (kostenlos, für Poster und Zuordnung): Den bekommst du unter <https://www.themoviedb.org/settings/api>. Trag ihn in den Einstellungen ein.
4. Optional: die ARM-URL eintragen (siehe unten).

Danach kannst du Port 8096 aus der `docker-compose.yml` entfernen. Flimmer spricht Jellyfin intern über das Docker-Netz an.

## Mehrere Festplatten (SD-Karte + USB)

1. Binde die USB-Festplatte auf dem Pi dauerhaft ein, z. B. unter `/mnt/usb`. Dafür trägst du sie in `/etc/fstab` mit `UUID=…` und der Option `nofail` ein.
2. Nimm in der `docker-compose.yml` bei **beiden** Diensten das Kommentarzeichen vor `/mnt/usb/flimmer:/media-usb` weg. Der Pfad muss in Flimmer und Jellyfin gleich sein.
3. In Flimmer gehst du auf **Einstellungen → Speicherorte → hinzufügen** und trägst Name `USB-Festplatte` und Pfad `/media-usb` ein. Wähl dort auch den Standard. Danach klickst du bei Jellyfin auf „Bibliotheken anlegen“, damit die Ordner der Festplatte in den Bibliotheken „Filme“ und „Serien“ landen.
4. Auf jeder Serienseite steht jetzt neben „Folgen“ ein Feld **Speicherort**. Was du dort wählst, gilt für alle Folgen dieser Serie, auch für die Abo-Downloads. Liegt eine Serie schon auf einer Platte, bleibt sie automatisch dort. Bei Filmen und ARM-Importen kannst du den Speicherort ebenfalls wählen, sonst gilt der Standard.

> Tipp: Häufige Schreibzugriffe nutzen SD-Karten schneller ab. Leg Downloads deshalb am besten standardmäßig auf die USB-Platte.

## Aktualisieren

```bash
cp scripts/update.env.example scripts/update.env   # Host & Ordner eintragen
./scripts/update.sh                                # oder: ./scripts/update.sh max@192.168.10.222
```

Das Skript verbindet sich per SSH (auch über Tailscale) und erledigt dann:
1. Es sichert die Datenbank nach `backups/`, die letzten 7 Sicherungen bleiben erhalten.
2. Es holt den neuen Code mit `git pull`.
3. Es baut bzw. zieht die Images neu und startet die Container.
4. Es wartet, bis Flimmer wieder antwortet.

Startet Flimmer nicht, setzt das Skript **automatisch auf die vorherige Version zurück**.

Für automatische Updates direkt auf dem Server, z. B. jede Nacht um 4 Uhr per Cron:

```cron
0 4 * * * cd ~/flimmer && ./scripts/update.sh --local >> update.log 2>&1
```

## ARM anbinden

ARM läuft bei dir auf einem anderen Rechner (ThinkPad), deshalb braucht Flimmer zwei Dinge:

### 1. Live-Status

In den Einstellungen trägst du unter **ARM-Web-Oberfläche** z. B. `http://192.168.10.50:8080` ein. Flimmer liest dann `json?mode=joblist` aus, das funktioniert ohne ARM-Login.

### 2. Fertige Rips automatisch importieren

Flimmer muss ARMs `COMPLETED_PATH` (Standard: `/home/arm/media/completed`) lesen und verschieben können.

**Variante A: NFS-Freigabe auf dem ThinkPad (empfohlen)**

```bash
# auf dem ThinkPad
sudo apt install nfs-kernel-server
echo "/home/arm/media/completed 192.168.10.0/24(rw,sync,no_subtree_check,all_squash,anonuid=1001,anongid=1001)" | sudo tee -a /etc/exports
sudo exportfs -ra
```

In der `docker-compose.yml` von Flimmer ersetzt du dann die ARM-Zeile durch ein NFS-Volume:

```yaml
services:
  flimmer:
    volumes:
      - arm-completed:/arm
volumes:
  arm-completed:
    driver: local
    driver_opts:
      type: nfs
      o: addr=192.168.10.50,rw,nfsvers=4
      device: ":/home/arm/media/completed"
```

**Variante B: Flimmer läuft auf demselben Rechner wie ARM.** Dann setzt du in der `.env` einfach `ARM_COMPLETED_PATH=/home/arm/media/completed`.

### 3. Webhook (sofortiger Import statt Minuten-Takt)

In den Flimmer-Einstellungen steht eine Webhook-URL. Die trägst du in ARMs `arm.yaml` ein:

```yaml
JSON_URL: "http://192.168.10.222:8080/api/arm/webhook/<token>"
```

Sobald ARM fertig ist, prüft Flimmer den Ordner, findet den Film, legt ihn in Jellyfin ab und hakt ihn auf deiner Bücherei-Merkliste ab.

> **Hinweis:** `SKIP_TRANSCODE: true` ist in Ordnung. Jellyfin transkodiert MPEG-2 beim Abspielen. Auf dem Pi 5 klappt das bei DVD-Auflösung problemlos.

### Rechtliches zum Rippen

Privatkopien sind nach § 53 UrhG erlaubt, aber **nicht**, wenn dabei ein wirksamer Kopierschutz umgangen wird (§ 95a UrhG). Das ist z. B. CSS bei vielen Kauf- und Leih-DVDs oder AACS bei Blu-rays. Flimmer importiert nur Dateien, die ARM schon erzeugt hat. Was du rippst, liegt in deiner Verantwortung.

## Bücherei (WinBIAP-WebOPAC)

Der OPAC unter `opac.winbiap.de/langenau` ist durch eine Bot-Prüfung (BunkerWeb mit Cap.js) geschützt. **Flimmer umgeht diesen Schutz nicht.** Deshalb gilt:

- Der Button "Bücherei" öffnet die passende OPAC-Suche in deinem Browser. Dort bestätigst du die Prüfung ganz normal selbst.
- Die Merkliste funktioniert komplett lokal.
- Lässt dich die Bücherei durch (zum Beispiel, wenn sie die IP deines Servers freischaltet), zeigt Flimmer Verfügbarkeiten direkt an. Der Parser folgt dabei dem Open-Source-Projekt [opacapp/libopac](https://github.com/opacapp/opacclient).

## Rechtliches zur Mediathek

Herunterladen aus den öffentlich-rechtlichen Mediatheken für den **privaten** Gebrauch gilt als Privatkopie, es gibt dort keinen Kopierschutz. Teile die Dateien nicht und stell Flimmer nicht öffentlich ins Netz. Setz also ein Passwort (`APP_PASSWORD`) oder betreib es nur im Heimnetz oder Tailnet.

## Ordnerstruktur

```
media/
├── Filme/
│   └── Der Buchladen der Florence Green (2017) [tmdbid-399283]/
│       ├── Der Buchladen der Florence Green (2017).mp4
│       ├── Der Buchladen der Florence Green (2017).nfo
│       ├── Der Buchladen der Florence Green (2017).de.srt
│       ├── poster.jpg
│       └── fanart.jpg
└── Serien/
    └── Der Bozen-Krimi (2015) [tmdbid-…]/
        ├── tvshow.nfo, poster.jpg
        └── Season 01/Der Bozen-Krimi S01E15 - Vergeltung.mp4
```

Sendungen ohne Staffel- und Folgennummer (z. B. Dokureihen) landen nach Jahr sortiert, also `Season 2026/… S2026E1202`.

## Entwicklung

```bash
cd server && npm i && npm run dev      # API auf :8080 (PORT=8099 für den Vite-Proxy)
cd web && npm i && npm run dev         # Frontend mit Hot-Reload
```

Der Stack ist bewusst schlank gehalten, damit er auf dem Pi flott läuft: Node 22 mit Fastify und dem eingebauten `node:sqlite`, das Frontend nutzt React, Vite, Tailwind, TanStack Query und hls.js. Die Reihen werden im Hintergrund vorgeladen und gecacht, deshalb erscheint die Startseite sofort.

### Umgebungsvariablen

| Variable | Standard | Bedeutung |
|---|---|---|
| `APP_PASSWORD` | – | Login-Passwort (leer = kein Login) |
| `DATA_DIR` | `/data` | SQLite-Datenbank & Cache |
| `MEDIA_DIR` | `/media` | Jellyfin-Medienordner |
| `ARM_COMPLETED_DIR` | – | Eingebundener ARM-`COMPLETED_PATH` |
| `JELLYFIN_URL` / `JELLYFIN_API_KEY` | – | Standardwerte, auch in den Einstellungen änderbar |
| `JELLYFIN_MEDIA_PATH` | `/media` | Pfad, unter dem **Jellyfin** die Medien sieht |
| `TMDB_API_KEY` | – | TMDB v3-Key oder v4-Token |
| `ARM_URL` | – | ARM-Weboberfläche |
| `OPAC_URL` | `https://opac.winbiap.de/langenau` | WebOPAC |

## Fire-TV-App

Unter `tv/` liegt eine native Android-TV-App für Fire TV und Android TV. Sie ist mit Jetpack Compose for TV gebaut, der Player ist Media3/ExoPlayer. Bei jedem Push baut GitHub Actions daraus die APK. Du findest sie unter **Releases → „Flimmer TV (neueste Version)“** und als Artefakt im Workflow „Fire TV App“.

- **Bedienung:** Wie bei Google TV oder Prime Video.
  - Seitenmenü links mit Suche, Start, Filme, Serien, Live-TV, Bibliothek, Downloads und Einstellungen.
  - Das Steuerkreuz springt immer genau ein Element weiter; die Reihe des fokussierten Elements rückt dabei an eine feste Position.
  - Oben zeigt die Startseite Hintergrundbild und Infos des fokussierten Titels.
  - Zurück springt zum Element, von dem du gekommen bist. Auf einer Hauptseite öffnet Zurück das Menü, ein zweites Zurück beendet die App.
  - Bei Folgen öffnet langes Drücken auf OK ein Menü mit „Abspielen“ und „Herunterladen“.
- **Player:**
  - OK oder Play/Pause pausiert.
  - ◀ ▶ spulen 10 Sekunden; gedrückt halten wird schneller, bis 60 Sekunden.
  - ⏩ ⏪ spulen 30 Sekunden.
  - ▼ schaltet Untertitel an oder aus.
  - ▲ oder Menü öffnet die Optionen: Untertitel, Qualität, von vorn.
  - Bei Serien startet die nächste Folge automatisch, mit Countdown.
  - Der Fortschritt wird gespeichert („Weiterschauen“).
- **Installation:**
  - Am Fire TV unter *Einstellungen → Mein Fire TV → Entwickleroptionen* „ADB-Debugging“ einschalten. Danach installierst du mit `adb connect <TV-IP>:5555 && adb install -r flimmer-tv.apk`.
  - Alternativ geht es mit der App *Downloader*.
- **Erster Start:** Beim ersten Start gibst du die Adresse deines Flimmer-Servers ein, z. B. `192.168.10.222:8080`.
- **Updates:** Die APK ist mit einem festen Schlüssel signiert (`tv/flimmer-tv.jks`), deshalb lassen sich neue Versionen einfach drüberinstallieren.
