# uani

[English](README.md) | 简体中文

`uani` 是基于 [`github.com/BGmi/BGmi`](https://github.com/BGmi/BGmi) 的 Go CLI 重写版本，保持原有命令、配置格式、数据库结构和数据源行为，同时将工具名称改为 `uani`。

- 仓库：https://github.com/HanamiSakiP/u-ani
- 当前版本：`1.0.1`

## 构建

需要 Go 1.26+：

```bash
go build -o uani ./cmd/uani
```

也可以直接运行：

```bash
go run ./cmd/uani --help
```

### 通过 go install 安装

```bash
go install github.com/HanamiSakiP/u-ani/cmd/uani@latest
uani --version
```

在当前源码目录中也可以本地安装：

```bash
go install ./cmd/uani
```

如果 `~/go/bin` 不在 `PATH` 中，需要先加入：

```bash
export PATH="$HOME/go/bin:$PATH"
```

> 首次安装需要 Go 1.26+。使用 `@latest` 前请确认仓库已经推送了带 `go.mod` 的版本标签或分支。

### 自升级

`uani upgrade` 会通过 Go 工具链安装最新版本并迁移本地数据库：

```bash
uani upgrade              # 检查最新版本，执行 go install ...@latest，再迁移数据库
uani upgrade --check      # 只检查最新版本，不安装
uani upgrade --force      # 已是最新版本时也重新安装
uani upgrade --version v1.2.3   # 安装指定版本
uani upgrade --local      # 使用本地源码构建并安装
uani upgrade --local --no-sync   # 不联网同步源码，直接使用现有 ${UANI_PATH}/source
uani upgrade --local --source-dir ./   # 使用指定源码目录（例如当前源码仓库）
uani upgrade --no-install # 跳过安装，只迁移数据库
```

远程升级成功后会同步一份源码到 `${UANI_PATH}/source`（默认 `~/.uani/source`），后续可以用 `--local` 从这份源码离线构建。源码目录中会写入 `.uani-source-version` 记录版本。执行 `uani install` 时也会尝试同步源码，可用 `--no-source` 跳过。Web 升级时也可以选择「远程 go install」或「本地源码」。

检查更新会优先读取 GitHub 仓库的最新 Release / Tag，因此新版本推送后会立即生效；GitHub 不可达时自动回退到 Go 模块代理。同步源码优先使用 Go 模块缓存，失败时直接下载 GitHub 对应版本的源码归档（tar.gz），不依赖模块代理是否已经收录该版本。GitHub API 触发限流时可设置 `UANI_GITHUB_TOKEN`（或 `GITHUB_TOKEN` / `GH_TOKEN`）提升额度。

也可以在 Web UI 的「设置 → 运行信息与升级」中操作：检查更新、指定版本、选择「远程 go install」或「本地源码」、同步源码。升级使用：

```bash
go install github.com/HanamiSakiP/u-ani/cmd/uani@latest
```

因此需要本机安装 Go，且 `GOBIN`（默认 `$GOPATH/bin`）中的 `uani` 是当前运行的二进制。升级完成后需要重启 `uani http` 才会加载新版本。

可选依赖：使用「用 Kazumi 下载番剧」功能时建议安装 `yt-dlp`（推荐）或 `ffmpeg`，程序会自动检测。Python 不是运行依赖，仅在需要兼容旧版 BGmi Python 脚本时才会使用。

## 快速开始

首次启动任一命令时，`uani` 会自动创建数据目录和默认配置文件，无需先执行 `install`。

```bash
# 选择一个数据源（bangumi_moe / mikan_project / dmhy）
./uani source mikan_project

# 更新番剧日历
./uani cal --update

# 搜索并订阅
./uani search "葬送的芙莉莲"
./uani add "葬送的芙莉莲" --episode 0

# 同步 Bangumi 追番（需先 uani sync login <token>）
./uani sync

# 下载新一集
./uani update

# 查看订阅 / 下载记录
./uani list
./uani seen mark "葬送的芙莉莲" 1
```

如需要初始化数据库、crontab 和配置，可执行：

```bash
./uani install --no-web
```

内置 Web 前端随二进制一起发布，不再需要下载外部前端资源。

默认数据目录为 `~/.uani`，可通过环境变量 `UANI_PATH` 指定：

```bash
UANI_PATH=/path/to/uani ./uani install --no-web
```

配置文件位于 `${UANI_PATH}/config.toml`，SQLite 数据库位于 `${UANI_PATH}/bangumi.db`。
启动时会自动创建：

- `${UANI_PATH}` 及上述各目录
- `save_path`、`cache_path`、`tmp_path`、`log_path`、`script_path`、`tools_path`、`front_static_path`
- `db_path` 所在目录
- 默认 `config.toml`（仅当文件不存在时）

## 命令

```text
uani install                 初始化目录、数据库、crontab 和配置
uani upgrade                 通过 go install 升级 uani 并迁移数据库
uani source <source>         切换数据源
uani config print            输出配置文件
uani config get <keys...>    读取配置项
uani config set <keys...>    修改配置项（--value）
uani search <keyword>        搜索种子
uani add <names...>          订阅番剧（支持 --bgm <bgm.tv 条目>）
uani cover                   下载所有番剧封面到本地
uani kazumi catalog          浏览 Kazumi 规则仓库
uani kazumi install <names>  安装指定 Kazumi 规则
uani kazumi list             查看已安装规则
uani kazumi update [names]   更新规则（默认全部）
uani kazumi remove <names>   删除规则
uani kazumi repository [url] 查看/设置规则仓库
uani kazumi acceleration     查看/设置番剧条目、规则仓库、图片加速
uani kazumi mirror [url]     查看/添加/切换/测试 Bangumi API 镜像
uani kazumi search <rule> <keyword>        用 Kazumi 规则搜索番剧
uani kazumi chapters <rule> <source>       查看剧集线路
uani kazumi download <rule> <name> <ep> <source>  下载剧集（也支持 --rule/--name/-e/--source）
uani kazumi downloads        查看 Kazumi 下载任务
uani sync                    同步 Bangumi 追番到本地订阅
uani sync login <token>      验证并保存 Bangumi Access Token
uani sync logout             清除已保存的 Bangumi 账号
uani sync status             查看追番同步状态
uani sync types [types...]   查看/设置要同步的收藏分类
uani delete <names...>       取消订阅（同时清除 Bangumi 收藏状态）
uani list                    查看订阅列表
uani filter <name>           设置字幕组 / 包含 / 排除 / 正则过滤
uani cal                     查看每周番剧日历
uani fetch <name>            查看某部番剧当前可下载剧集
uani update [names...]       获取并下载新剧集
uani history                 查看订阅历史
uani gen nginx.conf          生成 nginx 配置
uani debug info              查看运行时信息
uani http|web|serve          启动 HTTP API、Web 前端和 MCP 服务（可用 --no-web / --no-mcp / --api-only）
uani stop|kill-web           停止正在运行的 Web 服务（默认 8888 端口）
uani postprocess             处理已完成的下载并移动到格式化路径
uani seen mark <name> <ep>   标记剧集为已下载
uani seen forget <name> <ep> 取消已下载记录（下次 update 重新下载）
uani completion <shell>      生成 shell 补全脚本
```

`search` 支持 `--regex-filter`、`--dupe`、`--min-episode`、`--max-episode`、`--tag`、`--subtitle`、`--download`、`--download-as`。
`add` 支持 `--episode`、`--latest`、`--season`、`--save-path`、`--episode-offset`、`--display-name`，以及 `--bgm <id|URL>`。

### bgm.tv 订阅

可以用 bgm.tv 条目 ID 或链接添加订阅：

```bash
uani add --bgm 253
uani add --bgm https://bgm.tv/subject/253
```

- 如果 bgm.tv 条目能匹配当前数据源中的番剧，会按普通订阅处理，并补齐缺失封面。
- 如果数据源中没有对应条目，会创建“手动订阅”：使用 bgm.tv 的中文名/原名/别名、封面和星期信息，`update` 时在当前数据源中按标题和别名搜索种子。
- 手动订阅同样支持 `--episode`、`--latest`、`--season`、`--episode-offset`、`--display-name` 以及字幕组/包含/排除/正则过滤。
- 手动订阅依赖种子站标题匹配；如果数据源没有收录该番剧，或标题差异过大，可能无法下载。可通过 `uani filter` 调整过滤条件。
- HTTP 管理 API 的 `add` 也接受 `bgm_id` 或 `bgm_url`；MCP 的 `add` tool 接受 `bgm_id`/`bgm_url`。

### Bangumi 追番同步（同步订阅）

uani 支持像 Kazumi 的「追番」功能一样，把 Bangumi 账号里的收藏同步成本地订阅：

```bash
# 在 https://next.bgm.tv/demo/access-token 创建个人令牌
uani sync login <access_token>
uani sync status

# 把全部收藏同步为订阅
uani sync

# 先看会新增哪些订阅
uani sync --dry-run

# 同步「在看」和「想看」
uani sync types watching,wish
uani sync
```

- 默认同步全部收藏分类（`wish` 想看、`watched` 看过、`watching` 在看、`on_hold` 搁置、`dropped` 抛弃），可用 `uani sync types` 或 `uani sync --types` 选择需要的分类或 `all`。
- 同步时会读取 Bangumi 收藏的 `ep_status`，把已经看过的集数标记为已下载，从下一集开始下载；也可以使用 `--episode N` 或 `--latest` 覆盖。
- 已经在 uani 中订阅的番剧不会重复添加；数据源中能匹配到的番剧按普通订阅处理，匹配不到时创建手动订阅（使用标题和别名搜索种子）。
- 设置 `bangumi.sync_enabled = true` 后，每次执行 `uani update` 会先自动同步追番列表：

```bash
uani config set bangumi sync_enabled --value true
```

- Token 保存在 `${UANI_PATH}/config.toml` 的 `[bangumi]` 段中，请妥善保管；`uani sync logout` 会清除账号并关闭自动同步。

### Kazumi 规则仓库与访问加速

uani 内置 Kazumi 规则仓库管理。默认使用官方仓库
`https://raw.githubusercontent.com/Predidit/KazumiRules/main/`，支持浏览目录并只安装指定规则：

```bash
uani kazumi catalog AGE              # 搜索规则
uani kazumi install AGE mutefun      # 安装指定规则
uani kazumi install --all            # 安装仓库中的全部规则
uani kazumi list                     # 查看已安装规则
uani kazumi update                   # 更新全部已安装规则
uani kazumi remove AGE               # 删除规则
```

规则保存在 `${UANI_PATH}/kazumi/rules/*.json`，原始 JSON 内容与仓库保持一致。也可以使用自定义 raw 仓库：

```bash
uani kazumi repository https://raw.githubusercontent.com/<user>/<repo>/main/
uani kazumi repository --default
```

访问加速选项与 Kazumi 官网一致：

```bash
uani kazumi acceleration                              # 查看全部
uani kazumi acceleration bangumi mirror                # 番剧条目：direct / ech / mirror
uani kazumi acceleration rules ghProxy                 # 规则仓库：ghProxy / ghfast / gitcode / direct
uani kazumi acceleration image ech                     # 图片：direct / ech / mirror
```

- **番剧条目加速**：`direct` 访问官方 `next.bgm.tv` 接口，`mirror` 使用当前选中的 Bangumi 镜像，`ech` 使用 ECH 优先的 TLS 连接（不支持时会自动回退）。
- **规则仓库加速**：`ghProxy`（默认，`gh-proxy.org`）、`ghfast`（`ghfast.top`）、`gitcode`（`raw.gitcode.com` 镜像）或 `direct`；镜像只作用于官方 KazumiRules 仓库。
- **图片加速**：`mirror` 将 bgm.tv 图片交给 `https://wsrv.nl/`，`ech` 优先使用 ECH，`direct` 使用原图地址。封面下载和内置 Web UI 的时间表 / 推荐 / 详情图片都会通过 `/api/image` 代理应用该设置，失败时自动回退到镜像。
- 自定义代理仍使用全局 `proxy` 配置。

Bangumi 镜像支持添加多个并随时切换当前使用的地址：

```bash
uani kazumi mirror                          # 查看镜像列表，* 表示当前使用
uani kazumi mirror https://api.kazumi.fyi   # 添加并切换
uani kazumi mirror --add https://api.bgmapi.com
uani kazumi mirror --remove https://example.com
uani kazumi mirror --test                   # 测试当前镜像
uani kazumi mirror --test https://api.bgmapi.com
```

- 搜索会优先使用当前镜像，并并发尝试其他已配置镜像和内置 `https://api.bgmapi.com` 兜底。
- 默认使用 `https://next.bangumi.lat` 作为 p1 接口（时间表、详情、吐槽）的镜像源；`v0` 角色 / 关联和搜索会自动回退到 `https://api.kazumi.fyi` 等兼容镜像。吐槽额外保留公共兜底，所有来源都不可用时会返回可重试的「暂不可用」状态，而不是让页面直接报错。
- 设置页和「设置 → Kazumi 文件 → 网络设置」中同样可以添加、删除、测试和切换镜像；全部删除后恢复内置默认镜像。

HTTP 管理 API 提供 `/api/admin/kazumi/catalog`、`/api/admin/kazumi/rules`、`/api/admin/kazumi/rules/update`、`/api/admin/kazumi/settings`；MCP 新增 `kazumi_catalog`、`kazumi_list`、`kazumi_install`、`kazumi_update`、`kazumi_remove`、`kazumi_get_network`、`kazumi_set_network`。

Bangumi 追番同步提供 `/api/admin/bangumi/token`（POST/DELETE）、`/api/admin/bangumi/sync`（GET/POST/PATCH）以及 MCP tools `bangumi_sync_status`、`bangumi_sync`、`bangumi_set_token`、`bangumi_configure_sync`、`bangumi_logout`。

### 用 Kazumi 下载番剧

`uani http` 的内置前端包含 **Kazumi** 页面，可以直接使用已安装的 Kazumi 规则搜索番剧、选择线路和剧集并下载：

1. 在「Kazumi」页面安装规则（支持 XPath 与 API 规则）；
2. 在任意番剧详情中点击 **开始观看**。如果该番剧在 Kazumi 文件或本地目录中已有下载完成的剧集，会直接播放：默认从第 1 集开始，缺少第 1 集时播放缓存中集数最小的一集（例如只有第 05 集就播放第 05 集），有观看历史时续上上次的集数并定位进度；点击播放器中的 **返回** 可回到本地剧集列表选集，需要在线搜索时再点击 **在线搜索更多来源**。没有本地剧集时才会自动用所有已安装规则搜索番剧并列出播放来源；
3. 选择来源后加载剧集线路，每集都可以选择 **直接播放** 或 **下载**；
   未匹配到结果时可以点击 Bangumi 别名重新搜索；
4. 在「设置 → Kazumi 文件」中查看进度、播放或删除文件。

下载器按以下顺序自动选择，并在失败时自动尝试下一种：

- `yt-dlp`（推荐，可解析大多数播放页）；
- `ffmpeg`（已解析到 m3u8/mp4 直链时可用）；
- 内置 HLS 下载器（m3u8 主/媒体播放列表、AES-128 加密分片、fMP4）；
- 内置 HTTP 下载（mp4 直链）。

同时支持常见 MacCMS `player_aaaa` 播放器配置、加密直链和 player.js 播放页解析；对 LMM 等使用 `vxdev` 播放器的站点，会复现其 `vxdev.php` 签名请求并直接取得真实 mp4/m3u8 地址，行为与 Kazumi 官网播放链路一致。对于 7sefun 这类 `player.js` 内嵌广告播放器的站点，会优先跟随解码后的真实播放页，避免把广告 mp4 当成正片。像 `atom.php?url=<编码后的 m3u8>` 这类播放器包装页会自动解出真实媒体地址，不再把 HTML 包装页交给下载器导致一直停在 0%。下载时会先写入临时文件，成功后才替换正式文件；网络失败会自动重试，同一集已有文件在重新下载失败时会保留原文件。任务列表会实时显示已下载大小、速度与百分比；`yt-dlp` 长时间没有产生任何数据时会自动切换到备用下载方式。下载失败的任务可以在「设置 → Kazumi 文件」中点击 **重试** 或 **删除**；已完成的任务点击重试会先弹出确认，确认后才重新下载。下载成功后会自动清理同一集遗留的失败缓存/临时文件，并在安装了 `ffmpeg` 时把 TS/MKV 等浏览器不易播放的容器转封装为 MP4。「设置 → Kazumi 文件 → 下载设置」提供与 Kazumi 类似的两个并发滑杆（同时下载集数 1–5、分片并发数 1–10）和「缓存弹幕」开关；开启后每集下载完成会同时把弹幕写入同目录的 `<集数>.danmaku.json`，本地 / 离线播放会优先读取该缓存，弹幕获取失败不会影响视频任务。弹幕也可以单独缓存：「媒体文件」每集旁的 **缓存弹幕 / 更新弹幕** 按钮或播放器弹幕面板的 **缓存到本地** 可在不重新下载视频的情况下获取弹幕；已缓存剧集会显示醒目的「● 弹幕已缓存」标记与条数。

`giriGiriLove` 使用 API 规则，不包含验证码配置；此前搜索失败是因为 API 搜索返回的 `vod_id` 被错误拼接成 URL，现已修复，并增加了网络重试。对于确实启用了 WebView 验证码的规则，程序会明确提示需要验证码/登录 Cookie。

文件保存在 `save_path/kazumi/<番剧名>/`，通过 `/kazumi-files/` 提供播放。若站点需要验证码，请先在浏览器中完成验证；部分站点仍可能需要登录 Cookie。

命令行下载也支持更适合复制长链接的写法：

```bash
uani kazumi download --rule AGE --name "葬送的芙莉莲" -e 1 --source "https://..."
```

相关 API：

- `POST /api/admin/kazumi/search`：`{rule, keyword}`
- `POST /api/admin/kazumi/chapters`：`{rule, source}`
- `POST /api/admin/kazumi/download`：`{rule, name, episode, title, source}`
- `GET /api/admin/kazumi/downloads`、`DELETE /api/admin/kazumi/downloads/<id>`（取消）
- `POST /api/admin/kazumi/downloads/<id>/retry`（重试）
- `DELETE /api/admin/kazumi/downloads/<id>?delete=1`（删除任务及文件）
- `GET /api/admin/kazumi/files`、`DELETE /api/admin/kazumi/files?path=...`
- `GET/PUT /api/admin/kazumi/rules/<name>/file`：读取或保存规则 JSON
- `GET /api/image?url=...`：Bangumi 图片代理，自动应用「图片加速」设置（镜像 / ECH / 直连）

### 内置 Web 前端

前端已重写为内置的轻量单页应用，启动 HTTP 服务后直接访问 `/` 即可，无需安装或构建。界面已适配手机端：侧边栏抽屉、顶部操作区自动换行、卡片两列布局，详情弹窗和设置表单在窄屏下自动收敛为单列，并处理了刘海屏安全区域。主要功能：

- **追番**：参考 KazumiWeb 的收藏页：顶部分类标签（全部 / 在看 / 想看 / 看过 / 搁置 / 抛弃 / 已缓存）与数量统计、即时搜索（支持别名和多关键词）、排序（最近更新 / 番剧名称 / 集数进度 / 已缓存集数）、卡片 / 列表布局切换，并可在列表或卡片上直接修改 Bangumi 追番状态；顶部新增 **同步** 按钮，会依次执行已配置的 WebDAV 同步与 Bangumi 追番同步并刷新列表；列表显示更新日、记录集数和已缓存集数，点击 **开始观看** 直接播放本地剧集（默认第 1 集，缺集时播放缓存中最小集数，有历史记录时续上上次进度），不再先搜索在线来源；**已缓存** 只显示 Kazumi 文件中确实有已完成视频的番剧；支持更新检查、添加 / 删除订阅、**更新追番完整信息**（概述 / 角色 / 关联 / 制作人员 / 吐槽文字缓存，图片仅缓存封面、角色和关联）、**追番信息本地导入 / 导出**（可选择仅 JSON，或导出含已缓存封面和番剧文字信息的 ZIP；导入时自动识别 JSON / ZIP）、**下载库导入 / 导出**（导出为 ZIP 压缩包，内含真实视频文件、已缓存封面和番剧信息；导入时会补全缺失的已下载追番条目）、**缓存本地导出 / 导入**（番剧详情与吐槽文字，以及时间表 / 推荐缓存；不修改追番、订阅和已下载文件）；
- **历史记录**：位于 **设置 → 历史记录**，参考 Kazumi 的历史页，按最近观看时间展示在线与缓存记录：封面、番剧名、集数、观看进度 / 已看完、来源与时间；支持按番剧名 / 集名 / 来源即时搜索、在线 / 缓存筛选、继续观看（在线会重新解析原规则并定位到原线路与集数，缓存会直接打开本地文件）、删除单条记录与清空全部，追番和推荐页顶部的历史图标可直接跳转；播放器会自动记录进度并在再次打开同一集时定位到上次位置。启用 WebDAV 并勾选「同步观看历史」后，进度会在暂停 / 停止播放后自动合并到 `/kazumiSync/uani-history.json`，删除和清空也会通过墓碑记录同步到其他设备；
- **放送日历**：按星期展示当季已订阅番剧，取消订阅后会从日历中移除；
- **时间表**：Bangumi 当季番剧放送时间表，可按星期切换，点击卡片查看详情；打开页面会优先使用本地缓存（切换星期也直接使用本地缓存），过期的缓存会在后台自动刷新，不会阻塞页面；支持时间表 / 推荐缓存的单独 **导出 / 导入**（ZIP 压缩包，含已缓存封面和番剧文字信息）；
- **推荐**：与原版一致的「热门番组 + 日常 / 原创 / 校园 / 搞笑 / 奇幻 / 百合 / 恋爱 / 悬疑 / 热血 / 后宫 / 机战 / 轻改 / 偶像 / 治愈 / 异世界」分类；搜索会查询 Bangumi 全站，返回后立即预加载结果封面，在线搜索不可用时回退本地时间表匹配并提示；**更新缓存**会同时预取所有分类，进入推荐页也会后台预热其余分类，之后切换分类无需等待网络；分类列表与热门番组一样支持滚动加载更多，通过镜像按 `tag + offset` 从网络分页拉取（直连 / ECH 模式下分类也会自动使用支持 tag 的镜像接口）；封面统一走图片代理并自动在加速模式与镜像之间快速切换；
- **番剧搜索**：参考 KazumiWeb 的搜索页：固定在顶部的圆角搜索框、按条件查找入口与最近搜索记录；筛选面板支持排序方式（热度 / 排名 / 评分 / 匹配）、题材标签（含自定义标签）、放送季度或自定义日期、放送星期、评分与排名区间，以及「隐藏看过 / 抛弃」的本地过滤；结果以封面网格展示评分与年份，支持分页加载并可直接打开番剧详情；
- **设置**：参考 Kazumi 的设置页改为「应用 / 资源 / 其他」分组的分类导航（同步与镜像、数据源、历史记录、Kazumi 文件、运行与更新、数据与管理），选中分类后在右侧显示对应面板，手机端自动变为两列分类宫格；管理令牌、同步与镜像、运行信息与升级等原有功能全部保留；
- **设置 → 数据源**：在 Bangumi Moe / 蜜柑计划 / 动漫花园之间切换当前数据源，切换后会按命令行行为清空旧数据源的缓存与订阅；
- **设置 → 同步与镜像**：面板内通过按钮切换 **Bangumi 同步 / WebDAV 同步 / 镜像源**，镜像可添加、删除、测试并切换当前使用；WebDAV 面板可分别开启「同步收藏状态」与「同步观看历史」，观看历史默认开启并会在播放进度变化后自动延迟同步；
- **设置 → 历史记录**：原先独立的历史记录页面已融合进设置页，支持按番剧名 / 集名 / 来源即时搜索、在线 / 缓存筛选、继续观看、删除单条与清空全部；追番和推荐页顶部的历史图标可直接跳转；
- **设置 → 运行与更新**：检查版本、指定版本、远程 / 本地源码升级、同步源码，MCP 服务可以直接启用 / 关闭，立即生效并写回 `config.toml`；
- **设置 → Kazumi 文件**：原先独立的文件页面已融合进设置页。下载任务按番剧合并显示，带封面、进度状态汇总和可折叠的剧集列表；媒体文件按同名番剧合并，点击展开选集后播放 / 打开 / 删除；另含已安装规则、规则仓库、网络设置、规则文件查看 / 编辑；
- **设置 → 数据与管理**：管理令牌与缓存导出 / 导入 / 清理。

详情弹窗和图片预览都会限制在视口内，图片使用自适应缩放，不需要左右滚动条。图片预览支持「上一张 / 下一张」按钮，也可以使用键盘左右方向键切换。详情页支持通过按钮切换：

- **概述**：封面、评分、排名、放送日期、标签、简介；
- **吐槽**：用户短评、评分、时间；短评同样解析 BBCode 并支持点击 `[img]` 图片放大查看；
- **角色**：角色图片、关系、声优；角色图片和制作人员头像可点击放大查看；
- **关联**：关联条目，可继续点开查看；
- **制作人员**：导演、脚本、原作等制作信息。

详情页顶部的 **数据源下载** 按钮会使用「设置 → 数据源」中选择的资源站，按番剧名称、中文名与别名搜索匹配种子，支持单个下载、勾选或全选后批量加入下载队列。

「追番」和「放送日历」的卡片可以直接点开同一个详情弹窗；弹窗顶部提供「上一部 / 下一部」按钮，可在当前追番筛选结果或当前日历日内连续切换。详情弹窗的「本地信息」面板会显示该番的观看历史（上次观看集数与进度、已看集数），订阅中的番剧还会在「订阅中」标记下方显示观看历史摘要，本地剧集按钮会标记已看集数。时间表 / 推荐详情会自动预取相邻条目，更新缓存后上一部 / 下一部无需等待网络。本地视频播放器会显示「已缓存 N 集」，并列出可点击的本地剧集，点击即可切换播放。进入预播放页会先显示本地信息与上次缓存的播放来源 / 线路、分集评论，网络数据在后台刷新；详情页会提前预热这些数据，因此再次播放时无需等待搜索结果。多个来源会并行探测，行为与 Kazumi 一致：所有已安装规则同时发起检索、单规则 12 秒超时，详情页预热与「播放来源」共用同一份搜索结果缓存，因此打开来源列表或点「开始观看」都不会重复请求同一规则；拿到剧集线路后立即显示集数按钮（集数与详情页的选集一致，定位 / 视图 / 下载按钮可用），不再等待视频地址解析完成；只提供网页播放器的来源（如 7sefun 等规则）会自动回退到内嵌网页播放器，也可以点「新窗口打开」。播放页参考 KazumiWeb：宽屏时视频在左、选集 / 评论 / 弹幕面板在右，窄屏时上下排列；选集面板内可直接切换播放来源与线路，支持列表 / 网格视图切换；点击圆形下载图标会打开集数选择弹窗，可手动勾选或全选后批量下载；提供上一集 / 下一集、倍速、画面比例、全屏、画中画与重新解析控制，并支持空格、方向键、F、M、P 快捷键。在线播放会自动按 Bangumi 条目和集数匹配弹弹play 弹幕，在视频上以滚动 / 顶部 / 底部弹幕渲染；弹幕面板可开关弹幕、调整字号 / 不透明度 / 滚动时长，也可以手动搜索并切换弹幕源。在线和本地播放都会自动写入观看历史，重新打开同一集时会定位到上次观看位置；播放器「选集」来源列表对每个规则只展示一个最匹配的结果。播放器的「评论」面板会加载当前分集的 Bangumi 评论，支持切换分集、正序 / 倒序和显示回复；评论按 Kazumi 的评论卡片样式渲染，解析 BBCode 的粗体 / 斜体 / 颜色 / 链接 / 引用 / 剧透遮罩，回复默认折叠前两条并可展开剩余回复，`[img]` 图片会直接显示，点击即可在当前评论的图片组中放大预览。封面会下载到本地 `.cover`，详情数据首次读取后缓存到数据库，之后可离线预览。未自动匹配到 Bangumi 条目时，可在弹窗中手动输入 bgm.tv 条目 ID 或链接进行关联。已经订阅的番剧会在时间表 / 推荐 / 日历详情中自动识别，显示「订阅中」和位于 Bangumi 收藏旁的「未追」，不会再出现「添加订阅」。标记为未追时会同时清除该条目在 Bangumi 的收藏状态（想看 / 看过 / 在看 / 搁置 / 抛弃）；如果未配置 Access Token，则至少清除本地缓存并提示远程状态未清理。

**本地播放器**：播放本地剧集时，播放器顶部会出现 **本地播放器** 按钮，点击后由 `uani http` 所在机器启动外部播放器（例如 mpv / VLC / PotPlayer / IINA）。默认会自动探测常见播放器；也可以显式配置：

```toml
[player]
command = "mpv --fullscreen {path}"   # {path} 会替换为本地视频路径；留空则自动探测
```

Web 页面只把 `save_path` 或 Kazumi 文件目录内的媒体文件交给播放器，并会拒绝目录穿越和 HTTP 链接。打开本地播放器或「新窗口打开」时会自动暂停当前正在播放的视频。加载弹窗提供 **取消** 按钮，可中止正在进行的请求和等待。

详情弹窗采用参考 Animeko 的布局：顶部提供返回 / 首页 / 打开 bgm.tv 与上一部 / 下一部，封面右侧展示标题、放送时间 / 平台 / 订阅状态、连载进度与总集数、评分 / 排名 / 我的评分（保存在本地），并提供「选集」文字按钮和「继续观看」按钮；简介默认折叠 5 行，标签默认展示 8 个，均可「显示更多 / 收起」。详情标签页为「详情 / 吐槽 / 角色 / 关联 / 制作人员」。详情页顶部新增多行选集网格，集数刚好铺满两行时直接全部展示、不出现翻页，超出两行时才在右侧显示上一页 / 下一页；左侧提供下载管理入口，标题右侧用小字显示搜索别名，点击可查看全部别名；选集弹窗也使用剧照卡片。剧照会从本地视频自动截取，并显示缓存、已看完和播放进度角标。吐槽使用评论卡片布局，角色使用头像人物卡，关联使用海报卡片网格，制作人员使用「职位 / 姓名」网格。详情弹窗使用单一的收藏胶囊按钮，点击后在弹层中选择 **想看 / 看过 / 在看 / 搁置 / 抛弃 / 未追**；所有状态都会先保存在本地，未配置 Bangumi Access Token 也能正常收藏，配置后会自动同步到 Bangumi。在「追番」页面以外（放送日历、时间表、推荐、关联条目等）切换收藏状态时，会自动把该条目添加到 uani 订阅；在「追番」页面内只同步收藏状态。

管理操作需要输入 `[http] admin_token`，令牌仅保存在浏览器 localStorage。旧的外部前端仍可通过 `http.serve_static_files = true` 且 `front_static_path/index.html` 存在时覆盖内置页面。

### OpenList 网盘播放

uani 可以连接 OpenList（兼容 AList）读取网盘中的番剧文件并直接播放：

1. 在「设置 → OpenList 网盘」填写 OpenList 地址和 Token；没有 Token 时可填写用户名 / 密码，由 uani 自动登录。`浏览根目录` 可以限制到某个媒体目录。
2. 打开侧边栏「网盘」即可浏览目录、搜索视频并播放；播放器支持选集、倍速、全屏、画中画与重新加载。
3. 开启「自动匹配追番」后，打开追番详情或点击「开始观看」时，uani 会按番剧名 / 别名在 OpenList 根目录下搜索视频，并把匹配到的剧集加入可播放列表。Kazumi 文件与本地已下载剧集优先，不会被 OpenList 覆盖。

播放通过 `/api/openlist/stream` 代理，支持 HTTP Range 拖动进度，视频不会下载到本地。受密码保护的 OpenList 目录暂不支持。

```toml
[openlist]
url = "https://openlist.example.com"
token = ""          # 推荐；与用户名 / 密码二选一
username = ""
password = ""
root = "/"          # 只浏览和匹配这个目录
enabled = true
auto_match = true
```

相关 API：`GET /api/openlist/status`、`GET /api/openlist/list`、`GET /api/openlist/search`、`GET /api/openlist/match`、`GET /api/openlist/stream`，以及管理接口 `GET/PATCH /api/admin/openlist`、`POST /api/admin/openlist/test`。

### WebDAV 同步

WebDAV 用于在多个 uani 实例之间同步追番收藏状态，使用与 Kazumi 相同的 `/kazumiSync` 目录：

```bash
uani config set webdav url --value https://dav.example.com/remote.php/dav/files/user
uani config set webdav username --value user
uani config set webdav password --value app-password
```

也可以在「设置」页面填写 WebDAV 地址、用户名、密码后点击「立即同步」。支持两种方向：

- **云端 → 本地**（默认）：用云端收藏覆盖本地
- **本地 → 云端**：用本地收藏覆盖云端

收藏快照保存在 `/kazumiSync/uani-collectibles.json`，按 `bangumi_id` 保存收藏状态。观看历史保存在 `/kazumiSync/uani-history.json`，按「条目 + 集数 + 来源」合并并保留较新的进度；删除 / 清空操作会写入墓碑，避免其他设备把记录重新合并回来。历史同步不受收藏同步方向限制，始终双向合并。

```toml
[webdav]
enabled = true
sync_collectibles = true
sync_history = true      # 观看历史同步；默认开启
```

### 追番同步来源

追番页面右上角的「同步」可以在 **WebDAV + Bangumi**、**仅 WebDAV**、**仅 Bangumi** 之间切换，选择会保存到配置：

```toml
[sync]
follow_source = "both"   # both / webdav / bangumi
```

- `both`：先同步 WebDAV 收藏状态，再从 Bangumi 导入追番（默认，兼容旧行为）
- `webdav`：只同步 WebDAV 收藏状态 / 观看历史
- `bangumi`：只从 Bangumi 导入追番

设置 `bangumi.sync_enabled = true` 时，`uani update` 的 Bangumi 自动同步也遵循这个选择；来源不含 Bangumi 时不会自动导入 Bangumi 收藏。相关 API：`GET/PATCH /api/admin/sync/follows`。

### Bangumi 镜像

Bangumi API 镜像可以在设置页或「设置 → Kazumi 文件 → 网络设置」中管理，也可以使用 CLI：

```bash
uani kazumi mirror                                    # 查看列表
uani kazumi mirror https://api.kazumi.fyi             # 添加并切换
uani kazumi mirror --add https://api.bgmapi.com       # 只添加
uani kazumi mirror --remove https://example.com       # 删除
uani kazumi mirror --test                             # 测试当前镜像
```

镜像列表保存在 `[kazumi]` 段，`bangumi_mirror` 表示当前选择的镜像，`bangumi_mirrors` 是候选列表：

```toml
[kazumi]
bangumi_mirror = "https://api.kazumi.fyi"   # 当前使用
bangumi_mirrors = [
  "https://api.kazumi.fyi",
  "https://api.bgmapi.com",
]
```

搜索、详情和吐槽会优先使用当前镜像，并在失败时并发尝试其余镜像；默认镜像列表为 `https://next.bangumi.lat`（p1 时间表 / 详情 / 吐槽）、`https://api.kazumi.fyi`（v0 角色 / 关联 / 推荐）和 `https://api.bgmapi.com`（无需签名的 v0 搜索结果兜底）。不支持的路径会自动切换到兼容镜像。镜像测试会同时检查 `/p1/calendar`、旧版搜索和 `/v0/subjects/253`，避免把返回 HTTP 200 错误 JSON 的地址误判为可用。

## 数据源

- `bangumi_moe`：https://bangumi.moe/
- `mikan_project`：https://mikanani.me/
- `dmhy`：https://share.dmhy.org/

切换数据源会清空番剧、订阅、下载记录和字幕组缓存，与上游 `bgmi source` 行为一致。除了命令行 `uani source <source>`，也可以在 Web UI 的 **设置 → 数据源** 中切换。

## 下载器

配置项 `download_delegate` 支持：

- `aria2-rpc`
- `transmission-rpc`
- `qbittorrent-webapi`
- `deluge-rpc`
- `noop`（仅记录，不实际下载，适合测试）

RPC 地址、端口、用户名、密码等配置项与原版一致。


```python
from bgmi.script import ScriptBase
from bgmi.utils import parse_episode
```

脚本中的 `ScriptBase.Model`（`bangumi_name`、`update_time`、`cover`、`due_date`、`source`、`bangumi_id`、`subtitle_list`、`max_page`）以及 `get_download_url()` 均按原版方式工作。

- Python 解释器可通过 `UANI_PYTHON` 指定（兼容旧的 `BGMI_PYTHON`）。
- 如果环境中安装了 `anime_episode_parser`，shim 会优先使用它；否则使用内置回退解析。

## HTTP / Web / MCP

Go 版本内置了与上游 `bgmi_http` 对应的 HTTP 服务：

```bash
uani http --address 0.0.0.0 --port 8888
# 简写
uani http -a 0.0.0.0 -p 8888

# 不启动 MCP
uani http --no-mcp

# 不启动 Web UI，只保留 JSON API 和媒体文件
uani http --no-web

# 只启动 API（Web 和 MCP 都关闭）
uani http --api-only

# 停止正在运行的 Web 服务（默认 8888 端口）
uani stop
uani web stop
uani web stop -p 9999
```

默认监听 `0.0.0.0:8888`，同时启动 JSON API、Web UI 和 MCP。启动前会自动创建数据目录、配置文件和数据库。如果端口已被旧的 `uani` 实例占用，启动时会先结束旧进程再重新监听，无需手动 `kill`；也可以在另一个终端用 `uani stop`（或 `uani web stop`）单独停止服务。

需要永久关闭其中某个服务时，可以写配置：

```bash
uani config set http disable_web --value true
uani config set http disable_mcp --value true
```

再次设为 `false` 即可恢复。服务启动后会在后台补齐缺失封面；也可以随时手动执行：

```bash
uani cover
```

封面保存在 `cache_path/covers/`，Web 前端通过 `/covers/...` 访问（旧路径 `/bangumi/.cover/...` 仍兼容）。

- Web API：`/api/index/{index|old}`、`/api/player/<bangumi_id>`、`/api/calendar`
- Kazumi 浏览 API：`/api/kazumi/timeline`、`/api/kazumi/recommend`、`/api/kazumi/recommend/all`、`/api/kazumi/subject/<id>`
- 番剧搜索 API：`/api/bangumi/search?keyword=...&sort=heat&tag=...&airDate=YYYY-MM-DD..YYYY-MM-DD&rank=1..5000&score=7..10&weekday=1,6&offset=0`
- 番剧详情 API：`/api/kazumi/lookup`、`/api/kazumi/subject/<id>/{characters|staff|relations|comments|episodes|episode-comments}`
- 观看历史 API：`GET /api/history`（`?sync=1` 先从 WebDAV 合并）、`GET /api/history/progress?kind=&subject_id=&name=&episode=&source=`、`POST /api/history`、`DELETE /api/history?all=1`、`DELETE /api/history?kind=&subject_id=&name=&source=`
- 弹幕 API：`/api/danmaku?bangumiId=<id>&episode=<n>`（按 Bangumi ID 自动匹配）、`/api/danmaku/search`、`/api/danmaku/episodes`、`/api/danmaku/episode`（弹幕源手动切换）
- 弹幕缓存 API：`POST /api/admin/kazumi/danmaku/cache`（JSON：`path` / `bangumi_id` / `episode` / `name`）、`DELETE /api/admin/kazumi/danmaku/cache?path=&episode=`（单独缓存 / 删除弹幕，不需要重新下载视频）
- 收藏状态 API：`GET /api/admin/bangumi/collection/<id>`、`POST /api/admin/bangumi/collection`、`POST /api/admin/bangumi/link`
- 缓存导入 / 导出 API：`GET /api/admin/cache/export`、`POST /api/admin/cache/import`（别名：`/api/admin/bangumi/cache/{export|import}`、`/api/admin/kazumi/cache/{export|import}`）
- 下载库导入 / 导出 API：`GET /api/admin/kazumi/downloads/export`、`POST /api/admin/kazumi/downloads/import`（ZIP：真实视频文件 + 已缓存封面 + 番剧信息 + 下载记录）
- 追番备份 API：`GET /api/admin/bangumi/export/bundle`、`POST /api/admin/bangumi/import/bundle`（ZIP：追番列表 + 已缓存封面 + 番剧文字信息）
- Kazumi 浏览缓存 API：`GET /api/admin/kazumi/browse/export`、`POST /api/admin/kazumi/browse/import`（ZIP：时间表 / 推荐缓存 + 已缓存封面 + 番剧文字信息）
- 管理 API：`/api/admin/*`，需要 `Authorization: Bearer <admin_token>`
- 自升级 API：`GET /api/admin/upgrade`（检查版本、源码目录）、`POST /api/admin/upgrade`（`go install`，body 可选 `{"mode":"remote|local","version":"v1.2.3"}`）、`POST /api/admin/upgrade/source`（同步源码，body 可选 `{"version":"v1.2.3"}`）
- 本地播放器 API：`POST /api/admin/play-local`（body `{"path":"/bangumi/..."}` 或 `{"path":"/kazumi-files/..."}`）
- 服务开关 API：`GET/PATCH /api/admin/http/settings`（`mcp_enabled`，修改后立即生效并写入配置）
- 日历订阅：`/resource/calendar.ics`
- MCP：`POST /mcp`（Streamable HTTP）、`GET /mcp/sse`、`POST /mcp/messages`
- 内置 Web UI：`/`（随二进制发布，无需安装）
- 媒体文件：`/bangumi/` 提供 `save_path`，`/kazumi-files/` 提供 Kazumi 下载目录，`/covers/` 提供封面缓存
- Web 前端静态资源启用 gzip 压缩与长期缓存（HTML 入口保持 no-cache），API 响应不缓存以保证数据实时性

管理 API 和 MCP 使用配置中的 `[http] admin_token`：

```bash
uani config get http admin_token
```

启动 HTTP 服务后打开 `http://127.0.0.1:8888/`，在侧边栏「设置」或令牌入口填入该 token 即可管理。

如需使用旧版外部前端，可设置 `http.serve_static_files = true` 并确保 `front_static_path/index.html` 存在。

MCP 客户端示例（Codex / Streamable HTTP）：

```toml
[mcp_servers.uani]
url = "http://127.0.0.1:8888/mcp"
headers = { Authorization = "Bearer <admin_token>" }
```

SSE 客户端使用 `http://127.0.0.1:8888/mcp/sse`。可用 MCP tools：上游兼容的 `cal`、`list`、`add`、`delete`、`search`、`update`、`seen`、`seen_forget`、`seen_mark`、`download`、`download_status`、`get_filter`、`set_filter`、`postprocess`、`set_status`，Kazumi 的 `kazumi_catalog`、`kazumi_list`、`kazumi_install`、`kazumi_update`、`kazumi_remove`、`kazumi_get_network`、`kazumi_set_network`、`kazumi_search`、`kazumi_chapters`、`kazumi_download`、`kazumi_download_status`、`kazumi_files`，以及 Bangumi 追番同步的 `bangumi_sync_status`、`bangumi_sync`、`bangumi_set_token`、`bangumi_configure_sync`、`bangumi_logout`。

## 配置

配置使用 TOML，兼容上游 BGmi 5.x 字段，例如：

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
# 弹幕（弹弹play 兼容接口）。留空使用官方接口和内置客户端凭证；
# 也可指向自建代理，并通过 danmaku_app_id / danmaku_app_key 提供凭证。
danmaku_api_url = ""
danmaku_app_id = ""
danmaku_app_key = ""

[player]
command = ""                         # 例如 "mpv --fullscreen {path}"；留空自动探测

[kazumi]
rule_repository = ""                 # 空值表示官方 KazumiRules 仓库
bangumi_acceleration = "mirror"      # direct / ech / mirror
bangumi_mirror = "https://next.bangumi.lat"   # 当前使用的 Bangumi 镜像（p1 默认）
bangumi_mirrors = ["https://next.bangumi.lat", "https://api.kazumi.fyi", "https://api.bgmapi.com"]
rules_mirror = "ghProxy"             # ghProxy / ghfast / gitcode / direct
image_acceleration = "ech"           # direct / ech / mirror

[kazumi_download]
parallel_episodes = 3                # 同时下载集数（1–5），参考 Kazumi「同时下载集数」
parallel_segments = 4                # 每集分片并发数（1–10），参考 Kazumi「分片并发数」
download_danmaku = true              # 下载完成后同时缓存 <集数>.danmaku.json，离线也能加载弹幕

[bangumi]
access_token = ""                    # Bangumi 个人令牌，uani sync login 会写入
username = ""
sync_types = ["wish", "watched", "watching", "on_hold", "dropped"]
sync_types_version = 2
sync_enabled = false                 # 为 true 时 uani update 前自动同步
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

环境变量使用 `UANI_` 前缀（如 `UANI_SAVE_PATH`、`UANI_DB_PATH`、`UANI_DOWNLOAD_DELEGATE`、`UANI_DATA_SOURCE`、`UANI_BANGUMI_ACCESS_TOKEN` 等）。为便于从 BGmi 迁移，旧的 `BGMI_` 前缀仍会被识别。

## 数据库迁移

首次运行或执行 `uani install` / `uani upgrade` 时，会自动识别 v4 数据库并迁移到 v5：

- `bangumi`：`keyword` → `id`，`update_time` → `update_day`
- `followed`：单集 `episode` → 剧集集合 `episodes`，并合并旧 `filter` 表
- `download`：`name` → `bangumi_name`，新增 `task_id`

迁移后旧 `cover` 目录会重命名为 `.cover`。

## 开源许可

本项目基于 [GPL-3.0-only](LICENSE) 开源。

`SPDX-License-Identifier: GPL-3.0-only`

## 测试

```bash
go test ./...
go vet ./...
```

测试覆盖配置自动初始化、剧集/季度解析、数据源 HTML/XML 解析、控制器、数据库迁移、路径格式化、Kazumi 规则仓库/加速、Kazumi XPath/API 规则解析、Bangumi 剧情详情/角色/制作人员/关联缓存、缓存导入/导出、追番备份、下载库导入/导出、Kazumi 媒体文件元数据、收藏状态切换、内置 Web UI、Bangumi 追番同步，以及可选的 Python 脚本兼容（无 Python 时自动跳过）。

## 与上游的说明

- 上游的 FastAPI Web 服务与 MCP 入口已由 `uani http` 以原生 Go 实现，接口路径和行为尽量保持兼容。
- `uani install` 会安装 crontab，与上游一致；如不希望修改 crontab，可使用测试环境或手动执行其他初始化步骤。
- Python 脚本导入路径仍为 `bgmi.*`，以保持脚本兼容。
- CLI 提示信息保持上游英文风格。
