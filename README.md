# uani

English | [简体中文](README.zh-CN.md)

`uani` is a Go CLI rewrite based on [`github.com/BGmi/BGmi`](https://github.com/BGmi/BGmi). It preserves the original commands, configuration format, database schema, and data-source behavior while renaming the tool to `uani`.

- Repository: https://github.com/HanamiSakiP/u-ani
- Current version: `1.0.1`

## Build

Requires Go 1.26+:

```bash
go build -o uani ./cmd/uani
```

You can also run it directly:

```bash
go run ./cmd/uani --help
```

### Install with go install

```bash
go install github.com/HanamiSakiP/u-ani/cmd/uani@latest
uani --version
```

You can also install from the current source directory:

```bash
go install ./cmd/uani
```

If `~/go/bin` is not in `PATH`, add it first:

```bash
export PATH="$HOME/go/bin:$PATH"
```

> The first install requires Go 1.26+. Before using `@latest`, make sure the repository has pushed a version tag or branch that includes `go.mod`.

### Self-upgrade

`uani upgrade` installs the latest version through the Go toolchain and migrates the local database:

```bash
uani upgrade              # check for the latest version, run go install ...@latest, then migrate the database
uani upgrade --check      # only check for the latest version, do not install
uani upgrade --force      # reinstall even when already up to date
uani upgrade --version v1.2.3   # install a specific version
uani upgrade --local      # build and install from the local source
uani upgrade --local --no-sync   # do not sync source over the network; use the existing ${UANI_PATH}/source
uani upgrade --local --source-dir ./   # use a specific source directory (for example, the current source repository)
uani upgrade --no-install # skip installation and only migrate the database
```

After a successful remote upgrade, a copy of the source is synced to `${UANI_PATH}/source` (`~/.uani/source` by default), so later you can build offline with `--local`. A `.uani-source-version` file records the version in the source directory. `uani install` also tries to sync the source; pass `--no-source` to skip it. Web upgrades can also choose between "remote go install" and "local source".

Update checks read the latest GitHub Release / Tag first, so new versions take effect immediately after they are pushed; when GitHub is unreachable, the Go module proxy is used as a fallback. Source syncing uses the Go module cache first; if that fails, it downloads the source archive (tar.gz) for the corresponding GitHub version directly, without depending on whether the module proxy has indexed that version. If the GitHub API is rate-limited, set `UANI_GITHUB_TOKEN` (or `GITHUB_TOKEN` / `GH_TOKEN`) to raise the limit.

You can also use **Settings → Runtime & Upgrade** in the Web UI to check for updates, specify a version, choose "remote go install" or "local source", and sync the source. Upgrades use:

```bash
go install github.com/HanamiSakiP/u-ani/cmd/uani@latest
```

Go must therefore be installed on the machine, and the `uani` in `GOBIN` (`$GOPATH/bin` by default) must be the binary that is currently running. After the upgrade, restart `uani http` to load the new version.

Optional dependencies: when using "download anime with Kazumi", installing `yt-dlp` (recommended) or `ffmpeg` is recommended; the program detects them automatically. Python is not a runtime dependency and is only used for compatibility with legacy BGmi Python scripts.

## Quick start

On the first run of any command, `uani` creates the data directory and a default configuration file automatically; there is no need to run `install` first.

```bash
# Choose a data source (bangumi_moe / mikan_project / dmhy)
./uani source mikan_project

# Update the anime calendar
./uani cal --update

# Search and subscribe
./uani search "Frieren"
./uani add "Frieren" --episode 0

# Sync Bangumi subscriptions (run uani sync login <token> first)
./uani sync

# Download new episodes
./uani update

# View subscriptions / download history
./uani list
./uani seen mark "Frieren" 1
```

To initialize the database, crontab, and configuration, run:

```bash
./uani install --no-web
```

The built-in Web frontend ships with the binary; no external frontend assets need to be downloaded.

The default data directory is `~/.uani`; you can override it with the `UANI_PATH` environment variable:

```bash
UANI_PATH=/path/to/uani ./uani install --no-web
```

The configuration file is located at `${UANI_PATH}/config.toml`, and the SQLite database is located at `${UANI_PATH}/bangumi.db`.
The following are created automatically on startup:

- `${UANI_PATH}` and the directories listed above
- `save_path`, `cache_path`, `tmp_path`, `log_path`, `script_path`, `tools_path`, `front_static_path`
- The directory containing `db_path`
- The default `config.toml` (only when the file does not exist)

## Commands

```text
uani install                 Initialize directories, database, crontab, and configuration
uani upgrade                 Upgrade uani via go install and migrate the database
uani source <source>         Switch the data source
uani config print            Print the configuration file
uani config get <keys...>    Read configuration values
uani config set <keys...>    Change configuration values (--value)
uani search <keyword>        Search torrents
uani add <names...>          Subscribe to anime (supports --bgm <bgm.tv subject>)
uani cover                   Download all anime covers locally
uani kazumi catalog          Browse the Kazumi rule repository
uani kazumi install <names>  Install the specified Kazumi rules
uani kazumi list             List installed rules
uani kazumi update [names]   Update rules (all by default)
uani kazumi remove <names>   Remove rules
uani kazumi repository [url] Show/set the rule repository
uani kazumi acceleration     Show/set anime subject, rule repository, and image acceleration
uani kazumi mirror [url]     Show/add/switch/test Bangumi API mirrors
uani kazumi search <rule> <keyword>        Search anime with a Kazumi rule
uani kazumi chapters <rule> <source>       Show episode routes
uani kazumi download <rule> <name> <ep> <source>  Download an episode (also supports --rule/--name/-e/--source)
uani kazumi downloads        List Kazumi download tasks
uani sync                    Sync Bangumi subscriptions to local subscriptions
uani sync login <token>      Validate and save a Bangumi Access Token
uani sync logout             Clear the saved Bangumi account
uani sync status             Show subscription sync status
uani sync types [types...]   Show/set the collection categories to sync
uani delete <names...>       Unsubscribe (also clears the Bangumi collection status)
uani list                    Show the subscription list
uani filter <name>           Set fansub group / include / exclude / regex filters
uani cal                     Show the weekly anime calendar
uani fetch <name>            Show currently downloadable episodes for an anime
uani update [names...]       Fetch and download new episodes
uani history                 Show subscription history
uani gen nginx.conf          Generate an nginx configuration
uani debug info              Show runtime information
uani http|web|serve          Start the HTTP API, Web frontend, and MCP server (supports --no-web / --no-mcp / --api-only)
uani stop|kill-web           Stop the running Web service (port 8888 by default)
uani postprocess             Process completed downloads and move them to the formatted path
uani seen mark <name> <ep>   Mark an episode as downloaded
uani seen forget <name> <ep> Forget a downloaded record (re-download on the next update)
uani completion <shell>      Generate a shell completion script
```

`search` supports `--regex-filter`, `--dupe`, `--min-episode`, `--max-episode`, `--tag`, `--subtitle`, `--download`, and `--download-as`.
`add` supports `--episode`, `--latest`, `--season`, `--save-path`, `--episode-offset`, `--display-name`, and `--bgm <id|URL>`.

### Subscribing with bgm.tv

You can add a subscription using a bgm.tv subject ID or URL:

```bash
uani add --bgm 253
uani add --bgm https://bgm.tv/subject/253
```

- If the bgm.tv subject matches an anime in the current data source, it is handled as a normal subscription and any missing cover is filled in.
- If the data source has no matching entry, a "manual subscription" is created using the bgm.tv Chinese name / original name / aliases, cover, and weekday information. During `update`, torrents are searched in the current data source by title and aliases.
- Manual subscriptions also support `--episode`, `--latest`, `--season`, `--episode-offset`, `--display-name`, and fansub group / include / exclude / regex filters.
- Manual subscriptions depend on torrent-site title matching. If the data source does not include the anime or the titles differ too much, downloads may fail. You can adjust the filters with `uani filter`.
- The HTTP management API `add` also accepts `bgm_id` or `bgm_url`; the MCP `add` tool accepts `bgm_id` / `bgm_url`.

### Bangumi subscription sync (sync subscriptions)

uani can sync the collections in your Bangumi account into local subscriptions, similar to Kazumi's "follow" feature:

```bash
# Create a personal token at https://next.bgm.tv/demo/access-token
uani sync login <access_token>
uani sync status

# Sync all collections as subscriptions
uani sync

# Preview which subscriptions would be added
uani sync --dry-run

# Sync "watching" and "wish"
uani sync types watching,wish
uani sync
```

- By default, all collection categories are synced (`wish`, `watched`, `watching`, `on_hold`, `dropped`). Use `uani sync types` or `uani sync --types` to select the categories you need, or `all`.
- Sync reads the `ep_status` of each Bangumi collection, marks already watched episodes as downloaded, and starts downloading from the next episode. `--episode N` or `--latest` can override this.
- Anime already subscribed in uani is not added again. Entries that match the data source are handled as normal subscriptions; otherwise a manual subscription is created (searching torrents by title and aliases).
- After setting `bangumi.sync_enabled = true`, every `uani update` first syncs the subscription list automatically:

```bash
uani config set bangumi sync_enabled --value true
```

- The token is stored in the `[bangumi]` section of `${UANI_PATH}/config.toml`; keep it safe. `uani sync logout` clears the account and disables automatic sync.

### Kazumi rule repository and access acceleration

uani includes Kazumi rule repository management. It uses the official repository
`https://raw.githubusercontent.com/Predidit/KazumiRules/main/` by default and supports browsing the directory and installing only selected rules:

```bash
uani kazumi catalog AGE              # Search rules
uani kazumi install AGE mutefun      # Install specific rules
uani kazumi install --all            # Install all rules in the repository
uani kazumi list                     # List installed rules
uani kazumi update                   # Update all installed rules
uani kazumi remove AGE               # Remove a rule
```

Rules are stored in `${UANI_PATH}/kazumi/rules/*.json`, and the raw JSON content matches the repository. A custom raw repository is also supported:

```bash
uani kazumi repository https://raw.githubusercontent.com/<user>/<repo>/main/
uani kazumi repository --default
```

Access acceleration options match the official Kazumi app:

```bash
uani kazumi acceleration                              # Show all
uani kazumi acceleration bangumi mirror                # Anime subjects: direct / ech / mirror
uani kazumi acceleration rules ghProxy                 # Rule repository: ghProxy / ghfast / gitcode / direct
uani kazumi acceleration image ech                     # Images: direct / ech / mirror
```

- **Anime subject acceleration**: `direct` uses the official `next.bgm.tv` API, `mirror` uses the currently selected Bangumi mirror, and `ech` prefers TLS connections with ECH (automatically falls back when unsupported).
- **Rule repository acceleration**: `ghProxy` (default, `gh-proxy.org`), `ghfast` (`ghfast.top`), `gitcode` (the `raw.gitcode.com` mirror), or `direct`; mirrors only apply to the official KazumiRules repository.
- **Image acceleration**: `mirror` sends bgm.tv images through `https://wsrv.nl/`, `ech` prefers ECH, and `direct` uses the original URL. Cover downloads and timeline / recommendation / detail images in the built-in Web UI go through the `/api/image` proxy, which applies this setting and falls back to the mirror on failure.
- Custom proxies still use the global `proxy` configuration.

Bangumi mirrors can be added in multiple entries and switched at any time:

```bash
uani kazumi mirror                          # List mirrors; * marks the current one
uani kazumi mirror https://api.kazumi.fyi   # Add and switch
uani kazumi mirror --add https://api.bgmapi.com
uani kazumi mirror --remove https://example.com
uani kazumi mirror --test                   # Test the current mirror
uani kazumi mirror --test https://api.bgmapi.com
```

- Searches prefer the current mirror and concurrently try other configured mirrors and the built-in `https://api.bgmapi.com` fallback.
- `https://next.bangumi.lat` is used by default as the mirror for p1 endpoints (timeline, details, comments); `v0` characters / relations and search automatically fall back to compatible mirrors such as `https://api.kazumi.fyi`. Comments additionally keep a public fallback. When all sources are unavailable, a retryable "temporarily unavailable" state is returned instead of making the page fail outright.
- The settings page and "Settings → Kazumi Files → Network Settings" also let you add, remove, test, and switch mirrors; removing all of them restores the built-in defaults.

The HTTP management API provides `/api/admin/kazumi/catalog`, `/api/admin/kazumi/rules`, `/api/admin/kazumi/rules/update`, and `/api/admin/kazumi/settings`; MCP adds `kazumi_catalog`, `kazumi_list`, `kazumi_install`, `kazumi_update`, `kazumi_remove`, `kazumi_get_network`, and `kazumi_set_network`.

Bangumi subscription sync provides `/api/admin/bangumi/token` (POST/DELETE), `/api/admin/bangumi/sync` (GET/POST/PATCH), and the MCP tools `bangumi_sync_status`, `bangumi_sync`, `bangumi_set_token`, `bangumi_configure_sync`, and `bangumi_logout`.

### Downloading anime with Kazumi

The built-in frontend served by `uani http` includes a **Kazumi** page that can search anime, choose routes and episodes, and download them directly with installed Kazumi rules:

1. Install rules on the "Kazumi" page (XPath and API rules are supported);
2. Click **Start watching** on any anime detail page. If Kazumi files or the local directory already contain completed episodes, playback starts immediately: episode 1 is used by default, and when episode 1 is missing the lowest cached episode is played (for example, episode 05 is played when it is the only cached episode). If there is watch history, the last watched episode is resumed with its saved position. Click **Back** in the player to return to the local episode list and choose another episode, or click **Search online for more sources** when an online search is needed. When there are no local episodes, all installed rules are searched automatically and playback sources are listed;
3. After choosing a source, episode routes are loaded; each episode can be **played directly** or **downloaded**;
   If no matching result is found, you can click a Bangumi alias to search again;
4. View progress, play, or delete files in "Settings → Kazumi Files".

Downloaders are selected automatically in the following order, with automatic fallback to the next one on failure:

- `yt-dlp` (recommended; can parse most playback pages);
- `ffmpeg` (usable when a direct m3u8/mp4 URL has been resolved);
- The built-in HLS downloader (m3u8 master/media playlists, AES-128 encrypted segments, fMP4);
- The built-in HTTP downloader (direct mp4 URLs).

It also supports common MacCMS `player_aaaa` player configurations, encrypted direct URLs, and player.js playback-page parsing. For sites that use the `vxdev` player, such as LMM, it reproduces the signed `vxdev.php` request and obtains the real mp4/m3u8 URL directly, matching the official Kazumi playback flow. For sites with `player.js` embedded ad players, such as 7sefun, it prefers the decoded real playback page so an ad mp4 is not treated as the main content. Player wrapper pages such as `atom.php?url=<encoded m3u8>` automatically resolve the real media URL instead of handing the HTML wrapper to the downloader and stalling at 0%. Downloads are written to a temporary file first and replace the final file only after success; network failures retry automatically, and when re-downloading an episode fails, the existing file is preserved. The task list shows downloaded size, speed, and percentage in real time; when `yt-dlp` produces no data for a long time, the program automatically switches to a backup download method. Failed tasks can be retried or deleted in "Settings → Kazumi Files"; retrying a completed task asks for confirmation before downloading again. After a successful download, leftover failed cache/temporary files for the same episode are cleaned up automatically, and when `ffmpeg` is installed, containers that browsers handle poorly, such as TS/MKV, are remuxed to MP4. **Settings → Kazumi Files → Download settings** exposes two Kazumi-style concurrency sliders (simultaneous episodes 1–5 and fragments per episode 1–10) plus a **Cache danmaku** switch. When enabled, each completed episode also writes its danmaku to `<episode>.danmaku.json` in the same directory; local / offline playback prefers that cache, and a danmaku fetch failure never affects the video task. Danmaku can also be cached independently: the **Cache danmaku / Update danmaku** button next to each episode in **Media files**, or **Cache locally** in the player's danmaku panel, fetches danmaku without re-downloading the video. Cached episodes show a prominent "● Danmaku cached" badge with the comment count.

`giriGiriLove` uses an API rule and does not include a captcha configuration; its earlier search failure was caused by the `vod_id` returned by the API search being incorrectly concatenated into a URL, which has been fixed, and network retries have been added. For rules that genuinely use WebView captchas, the program explicitly reports that a captcha/login cookie is required.

Files are saved under `save_path/kazumi/<anime name>/` and served for playback through `/kazumi-files/`. If a site requires a captcha, complete the verification in a browser first; some sites may still require login cookies.

Command-line downloads also support a syntax that is easier for pasting long URLs:

```bash
uani kazumi download --rule AGE --name "Frieren" -e 1 --source "https://..."
```

Related APIs:

- `POST /api/admin/kazumi/search`: `{rule, keyword}`
- `POST /api/admin/kazumi/chapters`: `{rule, source}`
- `POST /api/admin/kazumi/download`: `{rule, name, episode, title, source}`
- `GET /api/admin/kazumi/downloads`, `DELETE /api/admin/kazumi/downloads/<id>` (cancel)
- `POST /api/admin/kazumi/downloads/<id>/retry` (retry)
- `DELETE /api/admin/kazumi/downloads/<id>?delete=1` (delete the task and its file)
- `GET /api/admin/kazumi/files`, `DELETE /api/admin/kazumi/files?path=...`
- `GET/PUT /api/admin/kazumi/rules/<name>/file`: read or save the rule JSON
- `GET /api/image?url=...`: Bangumi image proxy that automatically applies the "image acceleration" setting (mirror / ECH / direct)

### Built-in Web frontend

The frontend has been rewritten as a lightweight single-page application built into the binary. Start the HTTP service and open `/`; no installation or build step is required. The interface is mobile-friendly: a drawer sidebar, automatically wrapping top action area, a two-column card layout, and detail dialogs and settings forms that collapse to a single column on narrow screens, with safe-area handling for notched displays. Main features:

- **Subscriptions**: modeled after KazumiWeb's collection page: top category tabs (All / Watching / Wish / Watched / On Hold / Dropped / Cached) with counts, instant search (supports aliases and multiple keywords), sorting (recently updated / anime title / episode progress / cached episode count), and card / list layout switching. Bangumi subscription status can be changed directly from the list or a card. A **Sync** button at the top runs the configured WebDAV sync and Bangumi subscription sync in sequence and refreshes the list. The list shows the update day, recorded episode, and cached episode count; clicking **Start watching** plays local episodes directly (episode 1 by default, the lowest cached episode when it is missing, and resumes the last position when history exists) instead of searching online sources first. **Cached** only shows anime that actually have completed videos in Kazumi files. It also supports update checks, adding / removing subscriptions, **updating full subscription information** (overview / characters / relations / staff / comment text caches, while images are cached only for covers, characters, and relations), **local subscription import / export** (JSON only, or a ZIP containing cached covers and anime text information; imports recognize JSON / ZIP automatically), **download library import / export** (a ZIP containing real video files, cached covers, and anime information; importing fills in missing downloaded subscription entries), and **local cache export / import** (anime details and comment text plus timeline / recommendation caches; does not modify subscriptions, follows, or downloaded files);
- **History**: lives under **Settings → History** and is modeled after Kazumi's history page, showing online and cached records by most recent viewing time: cover, anime title, episode, watch progress / finished, source, and time. It supports instant search by anime title / episode title / source, online / cached filtering, continue watching (online records re-resolve the original rule and jump to the original route and episode; cached records open the local file directly), deleting a single record, and clearing everything. The history icon at the top of the Subscriptions and Recommendations pages jumps straight to it. The player records progress automatically and seeks to the previous position when the same episode is opened again. With WebDAV enabled and "Sync watch history" checked, progress is merged into `/kazumiSync/uani-history.json` after pause / stop, and deletions and clears are propagated to other devices through tombstone records;
- **Airing calendar**: shows the current season's subscribed anime by weekday; unsubscribed anime is removed from the calendar;
- **Timeline**: Bangumi's current-season airing schedule, switchable by weekday, with clickable cards for details; the page uses the local cache first (switching weekdays also reads local cache directly) and refreshes stale data in the background without blocking. Timeline / recommendation caches can be **exported / imported** separately (ZIP containing cached covers and anime text information);
- **Recommendations**: the same categories as the original ("popular anime" plus daily / original / school / comedy / fantasy / yuri / romance / mystery / action / harem / mecha / light novel adaptation / idol / healing / isekai); searches query the entire Bangumi site and preload result covers immediately after they are returned; when online search is unavailable, it falls back to local timeline matching and shows a notice. **Update cache** prefetches all categories, and entering the recommendations page also warms the remaining categories in the background, so switching categories later requires no network wait. Category lists now support infinite scrolling like "popular anime", loading more pages from the network through the mirror with `tag + offset` (in direct / ECH mode categories automatically use the tag-capable mirror endpoint). Covers all go through the image proxy and quickly switch between acceleration modes and mirrors;
- **Anime search**: modeled after KazumiWeb's search page: a rounded search box fixed at the top, a conditional search entry point, and recent search history. The filter panel supports sorting (heat / rank / score / match), genre tags (including custom tags), airing season or a custom date range, airing weekday, score and rank ranges, and local filters for "hide watched / dropped". Results are shown in a cover grid with scores and years, support paginated loading, and open anime details directly;
- **Settings**: modeled after Kazumi's settings page, with grouped navigation under "App / Resources / Other" (Sync & Mirrors, Data Source, History, Kazumi Files, Runtime & Update, Data & Management). Selecting a group shows its panel on the right; on mobile it becomes a two-column grid. Existing features such as admin token, sync and mirrors, and runtime information and upgrades are all preserved;
- **Settings → Data Source**: switch the active source between Bangumi Moe, Mikan Project, and DMHY. Switching clears the old source's caches and subscriptions, matching the CLI behavior;
- **Settings → Sync & Mirrors**: buttons switch between **Bangumi Sync / WebDAV Sync / Mirrors**; mirrors can be added, removed, tested, and switched. The WebDAV panel can separately enable "Sync collection status" and "Sync watch history"; watch history is enabled by default and syncs automatically after playback progress changes with a delay;
- **Settings → History**: the formerly standalone history page is now merged into settings. It supports instant search by anime title / episode title / source, online / cached filtering, continue watching, deleting a single record, and clearing everything. The history icon at the top of the Subscriptions and Recommendations pages jumps straight to it;
- **Settings → Runtime & Update**: check the version, specify a version, upgrade from remote / local source, and sync source; the MCP service can be enabled / disabled directly and takes effect immediately, writing back to `config.toml`;
- **Settings → Kazumi Files**: the formerly standalone files page is now merged into settings. Download tasks are grouped by anime with covers, progress summaries, and collapsible episode lists; media files are grouped by anime title and can be expanded to play / open / delete episodes. It also includes installed rules, the rule repository, network settings, and rule file viewing / editing;
- **Settings → Data & Management**: admin token and cache export / import / cleanup.

Detail dialogs and image previews stay within the viewport, and images scale responsively without horizontal scrollbars. Image previews support previous / next buttons and the left / right arrow keys. Detail pages can switch between:

- **Overview**: cover, score, rank, air date, tags, and synopsis;
- **Comments**: user comments, scores, and timestamps; comments also parse BBCode and support clicking `[img]` images to enlarge them;
- **Characters**: character images, relations, and voice actors; character images and staff avatars can be clicked to enlarge;
- **Related**: related subjects that can be opened for further viewing;
- **Staff**: director, script, original work, and other production information.

The **Data source download** button at the top of a detail page searches the source selected under **Settings → Data Source** by the anime title, Chinese title, and aliases. Torrents can be downloaded individually or selected / selected all for batch download.

Cards on **Subscriptions** and **Airing Calendar** open the same detail dialog directly; the top of the dialog provides previous / next buttons to move continuously through the current subscription filter results or the current calendar day. The **Local info** panel in the detail dialog shows that series' watch history (last watched episode and position, and the number of watched episodes), subscribed series also show a watch-history summary below the "Subscribed" badge, and local episode buttons are marked as watched. Timeline / recommendation details prefetch adjacent entries automatically, so previous / next does not wait for the network after the cache is updated. The local video player shows "N cached episodes" and lists clickable local episodes; clicking one switches playback. The pre-play page paints local information plus the previously cached sources / routes and episode comments first, then refreshes the network data in the background; detail pages warm those caches ahead of time, so replaying an episode no longer waits for the source search. Sources are probed in parallel with the same behaviour as Kazumi: every installed rule is queried at once, each rule has a 12-second timeout, and the detail-page prefetch shares its search cache with the "play sources" sheet so the same rule is never requested twice. Episode buttons appear as soon as a route is known instead of waiting for stream resolution, the episode count / labels match the detail page's episode grid, and the locate / view / download buttons work there; rules that only expose a player page (such as 7sefun) fall back to an embedded web player with an "Open in new window" option. The player page is modeled after KazumiWeb: on wide screens the video is on the left and the episodes / comments / danmaku panels are on the right; on narrow screens they stack vertically. The episode panel can switch playback sources and routes directly and supports list / grid views. Clicking the round download icon opens an episode picker where episodes can be selected manually or all at once for batch download. It provides previous / next episode, playback rate, aspect ratio, fullscreen, picture-in-picture, and re-parse controls, and supports the Space, arrow key, F, M, and P shortcuts. Online playback automatically matches danmaku from Dandanplay by Bangumi subject and episode and renders them as scrolling / top / bottom danmaku over the video. The danmaku panel can toggle danmaku, adjust font size / opacity / scroll duration, and manually search and switch danmaku sources. Both online and local playback write watch history automatically, and reopening the same episode seeks to the previous position. The player's episode source list shows only the best-matching result for each rule. The player's **Comments** panel loads Bangumi comments for the current episode, supports switching episodes, ascending / descending order, and showing replies. Comments are rendered in Kazumi's comment-card style, parsing BBCode bold / italic / color / links / quotes / spoiler masks; replies are collapsed to the first two by default and the rest can be expanded, and `[img]` images are displayed directly and can be clicked to preview enlarged within the current comment's image group. Covers are downloaded to a local `.cover` file, and detail data is cached in the database after the first read for offline preview. When a Bangumi subject is not matched automatically, you can manually enter a bgm.tv subject ID or URL in the dialog to link it. Already-subscribed anime is recognized automatically in timeline / recommendation / calendar details, showing "Subscribed" and a "Not following" button next to the Bangumi collection statuses instead of "Add subscription". Marking it as not following also clears the Bangumi collection status for that subject (wish / watched / watching / on hold / dropped); if no Access Token is configured, at least the local cache is cleared and a notice says the remote status was not cleared.

**Local player**: when playing local episodes, a **Local player** button appears at the top of the player. Clicking it launches an external player on the machine running `uani http` (for example mpv / VLC / PotPlayer / IINA). Common players are detected automatically by default; you can also configure one explicitly:

```toml
[player]
command = "mpv --fullscreen {path}"   # {path} is replaced with the local video path; leave empty for auto-detection
```

The Web page only hands media files inside `save_path` or the Kazumi file directory to the player, and rejects path traversal and HTTP links. Opening the local player or "Open in new window" automatically pauses the currently playing video. The loading dialog provides a **Cancel** button to abort in-flight requests and waits.

The detail dialog follows an Animeko-inspired layout: back / home / open-on-bgm.tv and previous / next controls sit at the top; the cover is paired with title, air date / platform / subscription state, airing progress and total episodes, score / rank / my rating (stored locally), a text **Episodes** button and a continue-watching button. The detail tabs are **Details / Comments / Characters / Related / Staff**. An inline multi-row episode grid appears in the details tab: when every episode fits in two rows they are all shown with no pager, and previous / next page controls appear only when the list overflows; a download-manager entry sits on the left, search aliases appear as small clickable text next to the title, and the episode sheet uses the same still cards. Stills are captured from local videos and show cached / watched / progress badges. Comments use review cards, characters use avatar person cards, related entries use a poster-card grid, and staff use a position / name grid. The summary collapses to five lines and tags show eight by default, both with show more / show less. A single collection pill opens a popover with **Wish / Watched / Watching / On Hold / Dropped / Not following**; every state is saved locally first, so collections work without a Bangumi Access Token and sync automatically once one is configured. When changing collection status outside the **Subscriptions** page (airing calendar, timeline, recommendations, related subjects, etc.), the subject is automatically added to uani subscriptions; inside the **Subscriptions** page only the collection status is synced.

Management operations require the `[http] admin_token`, which is stored only in the browser's localStorage. The old external frontend can still override the built-in page when `http.serve_static_files = true` and `front_static_path/index.html` exists.

### OpenList playback

uani can read anime files from OpenList (AList compatible) and play them directly:

1. Open **Settings → OpenList** and enter the OpenList URL and token. If you do not have a token, enter a username and password and uani will log in automatically. **Browse root** can limit browsing to one media directory.
2. Open **OpenList** in the sidebar to browse directories, search for videos and play them. The player supports episode selection, playback speed, fullscreen, picture-in-picture and reloading.
3. With **Auto-match subscriptions** enabled, opening an anime detail page or clicking **Start watching** searches the OpenList root by title and aliases and adds the matched episodes to the playable list. Kazumi files and already-downloaded local episodes take priority and are never overwritten by OpenList.

Playback is proxied through `/api/openlist/stream`, supports HTTP Range seeking and does not download the video to disk. Password-protected OpenList directories are not supported yet.

```toml
[openlist]
url = "https://openlist.example.com"
token = ""          # Recommended; use either token or username/password
username = ""
password = ""
root = "/"          # Only browse and match below this directory
enabled = true
auto_match = true
```

Related APIs: `GET /api/openlist/status`, `GET /api/openlist/list`, `GET /api/openlist/search`, `GET /api/openlist/match`, `GET /api/openlist/stream`, and the admin endpoints `GET/PATCH /api/admin/openlist`, `POST /api/admin/openlist/test`.

### WebDAV sync

WebDAV syncs subscription collection status between multiple uani instances using the same `/kazumiSync` directory as Kazumi:

```bash
uani config set webdav url --value https://dav.example.com/remote.php/dav/files/user
uani config set webdav username --value user
uani config set webdav password --value app-password
```

You can also fill in the WebDAV URL, username, and password on the **Settings** page and click "Sync now". Two directions are supported:

- **Cloud → Local** (default): overwrite local collections with the cloud copy
- **Local → Cloud**: overwrite the cloud copy with local collections

Collection snapshots are saved in `/kazumiSync/uani-collectibles.json`, keyed by `bangumi_id`. Watch history is saved in `/kazumiSync/uani-history.json`, merged by "subject + episode + source" while keeping the newer progress. Delete / clear operations write tombstones so other devices do not merge the records back. History sync is not limited by the collection sync direction and always merges bidirectionally.

```toml
[webdav]
enabled = true
sync_collectibles = true
sync_history = true      # Watch history sync; enabled by default
```

### Follow sync source

The **Sync** button on the subscriptions page can use **WebDAV + Bangumi**, **WebDAV only**, or **Bangumi only**. The choice is persisted in the config:

```toml
[sync]
follow_source = "both"   # both / webdav / bangumi
```

- `both`: sync WebDAV collectibles first, then import Bangumi follows (the default, matching previous behaviour)
- `webdav`: only sync WebDAV collection status / watch history
- `bangumi`: only import follows from Bangumi

When `bangumi.sync_enabled = true`, the automatic Bangumi sync before `uani update` follows the same choice; Bangumi collections are not imported when the source does not include Bangumi. API: `GET/PATCH /api/admin/sync/follows`.

### Bangumi mirrors

Bangumi API mirrors can be managed on the settings page or in "Settings → Kazumi Files → Network Settings", or from the CLI:

```bash
uani kazumi mirror                                    # List mirrors
uani kazumi mirror https://api.kazumi.fyi             # Add and switch
uani kazumi mirror --add https://api.bgmapi.com       # Add only
uani kazumi mirror --remove https://example.com       # Remove
uani kazumi mirror --test                             # Test the current mirror
```

The mirror list is stored in the `[kazumi]` section; `bangumi_mirror` is the currently selected mirror, and `bangumi_mirrors` is the candidate list:

```toml
[kazumi]
bangumi_mirror = "https://api.kazumi.fyi"   # Currently in use
bangumi_mirrors = [
  "https://api.kazumi.fyi",
  "https://api.bgmapi.com",
]
```

Search, details, and comments prefer the current mirror and concurrently try the remaining mirrors on failure. The default mirror list is `https://next.bangumi.lat` (p1 timeline / details / comments), `https://api.kazumi.fyi` (v0 characters / relations / recommendations), and `https://api.bgmapi.com` (unsigned v0 search fallback). Unsupported paths automatically switch to a compatible mirror. Mirror tests check `/p1/calendar`, legacy search, and `/v0/subjects/253` at the same time, so an address that returns HTTP 200 with error JSON is not mistakenly treated as available.

## Data sources

- `bangumi_moe`: https://bangumi.moe/
- `mikan_project`: https://mikanani.me/
- `dmhy`: https://share.dmhy.org/

Switching data sources clears anime, subscriptions, download records, and fansub group caches, matching the behavior of upstream `bgmi source`. In addition to `uani source <source>`, the source can also be switched in the Web UI under **Settings → Data source**.

## Downloaders

The `download_delegate` configuration supports:

- `aria2-rpc`
- `transmission-rpc`
- `qbittorrent-webapi`
- `deluge-rpc`
- `noop` (record only, do not actually download; useful for testing)

RPC address, port, username, password, and other settings match the original.

```python
from bgmi.script import ScriptBase
from bgmi.utils import parse_episode
```

`ScriptBase.Model` in scripts (`bangumi_name`, `update_time`, `cover`, `due_date`, `source`, `bangumi_id`, `subtitle_list`, `max_page`) and `get_download_url()` work as in the original.

- The Python interpreter can be set with `UANI_PYTHON` (the legacy `BGMI_PYTHON` is also supported).
- If `anime_episode_parser` is installed in the environment, the shim uses it first; otherwise it uses the built-in fallback parser.

## HTTP / Web / MCP

The Go version includes an HTTP service corresponding to upstream `bgmi_http`:

```bash
uani http --address 0.0.0.0 --port 8888
# Short form
uani http -a 0.0.0.0 -p 8888

# Do not start MCP
uani http --no-mcp

# Do not start the Web UI; keep only the JSON API and media files
uani http --no-web

# Start only the API (both Web and MCP disabled)
uani http --api-only

# Stop the running Web service (port 8888 by default)
uani stop
uani web stop
uani web stop -p 9999
```

It listens on `0.0.0.0:8888` by default and starts the JSON API, Web UI, and MCP together. Data directories, the configuration file, and the database are created automatically before startup. If the port is already occupied by an old `uani` instance, startup ends the old process before listening again; no manual `kill` is needed. You can also stop the service separately from another terminal with `uani stop` (or `uani web stop`).

To permanently disable one of the services, write configuration:

```bash
uani config set http disable_web --value true
uani config set http disable_mcp --value true
```

Set them back to `false` to restore them. After the service starts, it fills in missing covers in the background; you can also run this manually at any time:

```bash
uani cover
```

Covers are stored in `cache_path/covers/` and accessed by the Web frontend through `/covers/...` (the old path `/bangumi/.cover/...` is still supported).

- Web API: `/api/index/{index|old}`, `/api/player/<bangumi_id>`, `/api/calendar`
- Kazumi browse API: `/api/kazumi/timeline`, `/api/kazumi/recommend`, `/api/kazumi/recommend/all`, `/api/kazumi/subject/<id>`
- Anime search API: `/api/bangumi/search?keyword=...&sort=heat&tag=...&airDate=YYYY-MM-DD..YYYY-MM-DD&rank=1..5000&score=7..10&weekday=1,6&offset=0`
- Anime detail API: `/api/kazumi/lookup`, `/api/kazumi/subject/<id>/{characters|staff|relations|comments|episodes|episode-comments}`
- Watch history API: `GET /api/history` (`?sync=1` merges from WebDAV first), `GET /api/history/progress?kind=&subject_id=&name=&episode=&source=`, `POST /api/history`, `DELETE /api/history?all=1`, `DELETE /api/history?kind=&subject_id=&name=&source=`
- Danmaku API: `/api/danmaku?bangumiId=<id>&episode=<n>` (matched automatically by Bangumi ID), `/api/danmaku/search`, `/api/danmaku/episodes`, `/api/danmaku/episode` (manual danmaku source switching)
- Danmaku cache API: `POST /api/admin/kazumi/danmaku/cache` (JSON: `path` / `bangumi_id` / `episode` / `name`), `DELETE /api/admin/kazumi/danmaku/cache?path=&episode=` (cache or remove danmaku independently without re-downloading the video)
- Collection status API: `GET /api/admin/bangumi/collection/<id>`, `POST /api/admin/bangumi/collection`, `POST /api/admin/bangumi/link`
- Cache import / export API: `GET /api/admin/cache/export`, `POST /api/admin/cache/import` (aliases: `/api/admin/bangumi/cache/{export|import}`, `/api/admin/kazumi/cache/{export|import}`)
- Download library import / export API: `GET /api/admin/kazumi/downloads/export`, `POST /api/admin/kazumi/downloads/import` (ZIP: real video files + cached covers + anime information + download records)
- Subscription backup API: `GET /api/admin/bangumi/export/bundle`, `POST /api/admin/bangumi/import/bundle` (ZIP: subscription list + cached covers + anime text information)
- Kazumi browse cache API: `GET /api/admin/kazumi/browse/export`, `POST /api/admin/kazumi/browse/import` (ZIP: timeline / recommendation caches + cached covers + anime text information)
- Management API: `/api/admin/*`, requires `Authorization: Bearer <admin_token>`
- Self-upgrade API: `GET /api/admin/upgrade` (check version and source directory), `POST /api/admin/upgrade` (`go install`; optional body `{"mode":"remote|local","version":"v1.2.3"}`), `POST /api/admin/upgrade/source` (sync source; optional body `{"version":"v1.2.3"}`)
- Local player API: `POST /api/admin/play-local` (body `{"path":"/bangumi/..."}` or `{"path":"/kazumi-files/..."}`)
- Service toggle API: `GET/PATCH /api/admin/http/settings` (`mcp_enabled`; changes take effect immediately and are written to the configuration)
- Calendar subscription: `/resource/calendar.ics`
- MCP: `POST /mcp` (Streamable HTTP), `GET /mcp/sse`, `POST /mcp/messages`
- Built-in Web UI: `/` (shipped with the binary; no installation required)
- Media files: `/bangumi/` serves `save_path`, `/kazumi-files/` serves the Kazumi download directory, `/covers/` serves the cover cache
- Web frontend static assets use gzip compression and long-term caching (the HTML entry stays no-cache), while API responses are not cached so data stays current

Management APIs and MCP use the `[http] admin_token` from the configuration:

```bash
uani config get http admin_token
```

After starting the HTTP service, open `http://127.0.0.1:8888/` and enter the token in the sidebar "Settings" or token entry to manage anything.

To use the legacy external frontend, set `http.serve_static_files = true` and make sure `front_static_path/index.html` exists.

MCP client example (Codex / Streamable HTTP):

```toml
[mcp_servers.uani]
url = "http://127.0.0.1:8888/mcp"
headers = { Authorization = "Bearer <admin_token>" }
```

SSE clients use `http://127.0.0.1:8888/mcp/sse`. Available MCP tools: the upstream-compatible `cal`, `list`, `add`, `delete`, `search`, `update`, `seen`, `seen_forget`, `seen_mark`, `download`, `download_status`, `get_filter`, `set_filter`, `postprocess`, `set_status`; Kazumi's `kazumi_catalog`, `kazumi_list`, `kazumi_install`, `kazumi_update`, `kazumi_remove`, `kazumi_get_network`, `kazumi_set_network`, `kazumi_search`, `kazumi_chapters`, `kazumi_download`, `kazumi_download_status`, `kazumi_files`; and Bangumi subscription sync's `bangumi_sync_status`, `bangumi_sync`, `bangumi_set_token`, `bangumi_configure_sync`, `bangumi_logout`.

## Configuration

The configuration uses TOML and is compatible with upstream BGmi 5.x fields, for example:

```toml
data_source = "mikan_project"
download_delegate = "aria2-rpc"
save_path = "/path/to/bangumi"
db_path = "/path/to/bangumi.db"
max_path = 3
enable_path_formatter = false
path_formatter = "{name}/S{season:02d}/S{season:02d}E{episode:02d}.{suffix}"

[http]
admin_token = "<random token>"
serve_static_files = false
disable_web = false
disable_mcp = false
# Danmaku (Dandanplay-compatible API). Leave empty to use the official API and built-in client credentials;
# you can also point it at a self-hosted proxy and provide credentials via danmaku_app_id / danmaku_app_key.
danmaku_api_url = ""
danmaku_app_id = ""
danmaku_app_key = ""

[player]
command = ""                         # For example "mpv --fullscreen {path}"; leave empty for auto-detection

[kazumi]
rule_repository = ""                 # Empty means the official KazumiRules repository
bangumi_acceleration = "mirror"      # direct / ech / mirror
bangumi_mirror = "https://next.bangumi.lat"   # Current Bangumi mirror (p1 default)
bangumi_mirrors = ["https://next.bangumi.lat", "https://api.kazumi.fyi", "https://api.bgmapi.com"]
rules_mirror = "ghProxy"             # ghProxy / ghfast / gitcode / direct
image_acceleration = "ech"           # direct / ech / mirror

[kazumi_download]
parallel_episodes = 3                # Simultaneous episode downloads (1–5), Kazumi-style
parallel_segments = 4                # Fragments per episode (1–10), Kazumi-style
download_danmaku = true              # Cache <episode>.danmaku.json after download for offline playback

[bangumi]
access_token = ""                    # Bangumi personal token; written by uani sync login
username = ""
sync_types = ["wish", "watched", "watching", "on_hold", "dropped"]
sync_types_version = 2
sync_enabled = false                 # When true, uani update syncs automatically before running
last_sync = 0

[openlist]
url = ""
token = ""
username = ""
password = ""
root = "/"
enabled = false
auto_match = true

[webdav]
url = ""
username = ""
password = ""
enabled = false
sync_collectibles = true
sync_history = true
last_sync = 0
```

Environment variables use the `UANI_` prefix (for example `UANI_SAVE_PATH`, `UANI_DB_PATH`, `UANI_DOWNLOAD_DELEGATE`, `UANI_DATA_SOURCE`, `UANI_BANGUMI_ACCESS_TOKEN`, etc.). To ease migration from BGmi, the old `BGMI_` prefix is still recognized.

## Database migration

On the first run or when running `uani install` / `uani upgrade`, a v4 database is detected automatically and migrated to v5:

- `bangumi`: `keyword` → `id`, `update_time` → `update_day`
- `followed`: single `episode` → the `episodes` set, merging the old `filter` table
- `download`: `name` → `bangumi_name`, adding `task_id`

After migration, the old `cover` directory is renamed to `.cover`.

## License

This project is open source under [GPL-3.0-only](LICENSE).

`SPDX-License-Identifier: GPL-3.0-only`

## Testing

```bash
go test ./...
go vet ./...
```

Tests cover automatic configuration initialization, episode/season parsing, data-source HTML/XML parsing, controllers, database migration, path formatting, the Kazumi rule repository/acceleration, Kazumi XPath/API rule parsing, Bangumi story details/characters/staff/relations caching, cache import/export, subscription backup, download library import/export, Kazumi media file metadata, collection status switching, the built-in Web UI, Bangumi subscription sync, and optional Python script compatibility (skipped automatically when Python is unavailable).

## Notes on upstream compatibility

- The upstream FastAPI Web service and MCP entry point are implemented natively in Go by `uani http`, with API paths and behavior kept as compatible as possible.
- `uani install` installs crontab, matching upstream; if you do not want to modify crontab, use a test environment or run the other initialization steps manually.
- Python script import paths remain `bgmi.*` to preserve script compatibility.
- CLI messages keep the upstream English style.
