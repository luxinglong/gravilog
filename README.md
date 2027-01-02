# Gravilog

Gravilog 是一个离线优先的个人日记 / 笔记编辑器。它的核心目标是让内容可以长期保存在一个可携带、可备份、可放进云盘同步目录的 JSON 文件中，同时保留接近日常写作软件的富文本体验。

macOS 客户端、Windows 安装版和网页版共用编辑器、日历、Excalidraw 画布和存储格式。桌面版自带运行时、公式和代码高亮资源。网页版可以通过本地 HTTP 服务打开。

## Gravilog 2.0.11 书架陈设

大卫胸像放在书格左侧，两本书并排靠右。白瓷达摩坐像放在另一格的右侧，两本书并排靠左。两尊雕像的投影和底座阴影随应用打包，离线可见。桌面端和 Android 沿用各自的书格尺寸、分页与阅读顺序。

达摩坐像取自大都会艺术博物馆藏[明晚期德化窑白瓷达摩坐像](https://www.metmuseum.org/art/collection/search/42547)（17 世纪，藏品编号 63.176，公有领域）。书架使用透明背景的图片，已包含底部接触阴影。大卫胸像沿用[原有图稿](artwork/david-bust.png)。

## Gravilog 2.0.9 桌面书架分页

macOS 和 Windows 根据窗口可用宽高安排书格，让书柜和翻页按钮同屏显示。藏书较多时，可点击书柜下方的箭头或按 Page Up、Page Down 翻页。末页保留相同的行列数和格子大小，调整窗口时保留正在预览的书。Android 延续 2.0.8 的布局，折叠屏展开后使用三列正方形书格。

## Gravilog 2.0.8 书架与输入流畅度

图书馆浅色模式采用纯白背景，左右两侧留出更多空间。桌面和展开的折叠屏使用三列正方形书格，窄屏按可用宽度调整列数。书脊按页数估算厚度，书名尽量单列排印。可以在书籍详情里补充页数，缺少页数时使用默认厚度。

Android 在输入时复用已有段落，减少组词期间的排版和格式检查。编辑长日记时，大型 OneDrive 草稿由后台线程编码，仍沿用原有的本机恢复文件格式。

## Gravilog 2.0.7 图书馆与写作体验

macOS、Windows 和 Android 共用米白色金属细框书柜，书脊配色与封面呼应。可以在书柜、列表和封面之间切换，按阅读状态和出版年份高亮书籍。书柜中的《大卫》大理石胸像随应用安装，离线即可显示。

Android 展开后左侧筛选、中间书柜、右侧预览。藏书较多时，可在书柜上左右滑动或点下方箭头翻页。右侧箭头仍按单本切换。旋转屏幕时会保留当前选中的书。

桌面端拖动窗口时复用书柜，尺寸稳定后重新排列。打开云盘日记时会重试暂时不可用的文件。Windows 还优化了中文输入和含大图日记的草稿保存，按两次 `Ctrl + Shift + F12` 可分别开始和结束输入延迟测量。

## Gravilog 2.0.3 分片同步（试用）

Windows 和 macOS 可在「设置 → 存储与同步 → 创建 2.0 分片副本」中生成独立副本。原日记和附件保持原样。已使用 2.0 分片的设备可直接更新到 2.0.3。等待云盘上传完成后，在 Android 和其他电脑选择同一个新子目录。请先阅读[迁移与回退指南](docs/journal-2.md)。

Android 直连 OneDrive 时可以按月或按页查看云端内容，单独加载长段落中的大图，完整核验后进入编辑。小分片限量并行下载，支持从直接上一版复用校验过的压缩增量。

新目录的 `diary.json` 是索引，可能包含少量压缩的日记内容，和 `parts/` 一起构成完整日记。三端按内容校验分片，保存时仅提交变动分片和索引。单文件备份仍通过「导出备份」生成。完整目录备份还应包括自动生成的 `history/`。下方关于 `diary.json` 和 `resources/` 的旧目录说明仅适用于未启用分片的日记。

## Gravilog 1.0.0

正文默认使用 16px 字号，表格使用 14px，标题、引用和代码自动套用各自的样式。图书馆可切换自动混排、书脊和封面视图。手机端支持个人 OneDrive 登录、目录浏览、离线副本和联网后的同步冲突处理。

## 长日记编辑

Android 和 Windows 在支持分区渲染的内核上，打开含 256 个以上顶层元素的日记时会按约 64 段分组。输入时复用光标所在分组，屏幕外的段落可以延后排版。其他平台从 240 个顶层元素起，临时取光标附近约 100 个节点作为编辑区。整篇日记仍然显示在同一页。拖选、全选和跨区操作使用全文编辑，中文输入法组词期间暂停移动编辑区。临时编辑区不会写入日记、恢复草稿或撤销记录，无需转换旧文件。

## 图书馆与任务

从 0.2.19 起，图书馆新增「读书不二」，一次专注一本书，读完再开始下一本。书架采用立体封面，可切换原封面与设计封面。任务面板更新看板、四象限和日历视图，支持搜索任务，突出进行中的事项和到期时间。旧书架若有多本在读，首次打开时可选择保留其中一本，其余移回想读。

从左下角的个人菜单打开图书馆或任务。图书馆支持记录纸书和电子书、关联日记、按阅读状态和出版年份筛选。macOS 与 Windows 桌面版支持联网查询书目和豆瓣资料。macOS Apple 芯片版可在安装本地模型后识别书架照片和电子书截图，并从 EPUB 读取书目与封面。

在 Apple 芯片 Mac 上，使用本机的 Python 环境运行 `./scripts/setup-book-ocr.sh` 可安装本地 OCR 和 EPUB 所需的运行环境。模型需要单独下载。

## Recent updates

- 新增 Excalidraw 画布：可从工具栏进入沉浸式画布，保存后以图片节点插入正文，并保留可再次编辑的 scene 数据。
- 画布资源支持目录模式外置保存：链接同步目录时，`diary.json` 只记录资源路径，预览图和场景文件会写入 `resources/canvas_xxx/preview.png` 与 `resources/canvas_xxx/scene.excalidraw.json`。
- 完善画布迁移、冲突合并、导入导出与资源清理：目录模式读取会自动水合外置资源，导出仍可生成自包含 JSON，删除或合并后不再引用的 `canvas_*` 资源目录会被清理。
- 画布图片支持正文内复制、粘贴和拖拽移动：复制粘贴会创建独立 `canvasId` 的画布副本，拖拽会把原画布移动到正文其他位置。
- Windows 启动脚本统一改为 npm/Node 启动，不再依赖 Python 或 Anaconda；本地服务器会自动寻找 `8765-8779` 之间的可用端口并打开浏览器。
- 日历月视图去掉日期格内的字数统计文本，保留内容量圆点提示，并加高日期格，缓解农历、节日和标记挤在一起的问题。
- 代码块编辑体验重做：输入和粘贴 Python 等代码时保持稳定的多行语法高亮，不再只高亮第一行或受回车影响。
- 代码块增加更舒适的内边距，改善文字贴边的问题；代码块删除按钮已移除，避免误删。
- 代码块支持更自然的 Markdown 交互：输入 ```python 后回车创建代码块，清空代码内容后会回到对应代码围栏，便于继续修改或退出。
- 标题支持类似 Markdown 的动态交互：可通过调整 `#` 数量改变标题层级，也支持自然新增和删除。
- 待办事项的勾选状态会写入快照，刷新或重新加载后仍能保持完成状态。
- 演示模式下的代码块改为高对比白底样式，并在选中代码块内部任意片段时展示完整代码块，避免深色背景上浅灰代码看不清。
- 演示模式会清理编辑层专用的高亮镜像节点，再重新渲染展示用高亮，避免代码显示重复或颜色失真。
- 刷新后重新链接文件时会重置撤销历史基线，首次撤销不会再把文档退回空内容。
- 新增端到端回归覆盖代码块粘贴、高亮稳定性、空代码块回退、标题 Markdown 交互和待办勾选持久化。

## 快速开始

### 搜索、编辑和个人资料

- 点击放大镜或按 Ctrl+F / ⌘F 搜索当前日记的全部正文。输入 `Gravilog 问题` 可查找同时包含两个词的段落。结果按写作日期从新到旧排列，未记录日期的内容列在最后。用上下键选择，回车跳转，Esc 关闭搜索或清除标记。搜索在本机运行。
- 在表格里用方向键移动光标，按住 Shift 选字。Tab 和 Shift+Tab 按行换格，到边界时移到相邻正文，没有相邻正文时留在原格。普通正文按 Tab 输入两个空格。
- 各端请打开同一份日记。更改头像、用户名或移除头像后，资料会随 `diary.json` 和导出的备份保存。旧日记下次保存时会带上本机原有资料。桌面版切回前台会检查单独的资料更新，若正文也有改动，请待云盘同步完成后重新打开。离线改动按现有同步机制处理，合并时分别保留用户名和头像中更新时间较晚的值。

### macOS 客户端

在 Apple 芯片 Mac 上，可以从 [GitHub Releases](https://github.com/luxinglong/gravilog/releases) 下载包含 macOS `.dmg` 的版本，也可以从源码打包。打开 `.dmg` 后把 `Gravilog` 拖进「应用程序」，再用 Finder、Dock 或 Spotlight 启动。仓库里的 `start-gravilog.command` 也会打开客户端。

macOS 客户端会记住你选定的同步目录，之后启动时自动连接。如果旧版尚未记住目录，升级后选择一次原目录即可继续使用其中的 `diary.json` 和 `resources/`。同步目录不可用、文件读取失败或存在未同步的本地草稿时，客户端会暂停并提示处理。

从 0.2.2 起，可通过 macOS 菜单栏的「Gravilog → 检查更新…」检查 GitHub Releases 上适用于 Apple 芯片的新版。确认后客户端会下载安装包并进行校验，等当前日记同步完成后替换应用并重启。

在「Gravilog → 本次更新…」可查看已安装版本的更新说明，离线时也能打开。

### Windows 安装版

Windows 0.2.20 将日记文件编码和同步校验移到后台，复用未改动的图片，减少长日记保存时的输入停顿。中文输入法选词时会等待文字确认后再定时保存草稿，连续编辑产生的目录写入会合并。升级后可以继续使用原同步目录和日记文件。

从 [GitHub Releases](https://github.com/luxinglong/gravilog/releases) 下载 `Gravilog-Setup-x64.exe`。

双击 `Gravilog-Setup-x64.exe` 安装到当前用户，安装后从开始菜单打开 Gravilog。桌面版内置 Electron、公式渲染和代码高亮资源。程序、快捷方式和安装包使用与 macOS 版相同的浅色图标。标题栏和窗口控制按钮随日间或夜间模式切换。

点窗口左下角的头像可打开个人菜单，查看用户名、进入设置或检查更新。设置中可以更换头像、编辑用户名和查看版本说明。同步目录与备份操作集中在「头像 → 设置 → 存储与同步」。通过此版本选定的目录会显示完整路径。旧版链接会保留，重新选择一次原目录即可显示其完整路径。Windows 标题栏显示默认应用图标和 Gravilog 名称，macOS 标题栏不显示标志。

从 0.2.17 起，应用启动时会向 GitHub 检查 Windows 正式版。头像上的圆点表示有可用更新。在「头像 → 设置 → 应用版本」点击「下载并安装」，可查看下载进度。下载完成后会校验大小和 SHA-256，等待日记保存，退出后由安装窗口显示进度，安装完成后自动打开新版。关闭设置可以继续写作，下载完成后请回到设置点击「继续安装」。未保存的日记或同步冲突会暂停安装。

Windows 和 macOS 客户端通过原生目录连接时，会把未同步的日记写入当前用户配置目录下的独立恢复草稿。输入停顿约 450 毫秒后保存草稿，连续输入时约每 3 秒保存一次。停顿约 5 秒或编辑器失去焦点时写入同步目录。关闭窗口前会等待保存，写入失败且没有可恢复的草稿时会阻止关闭。启动时若恢复草稿与目录文件不同，请核对两份内容后再选择或合并。

右下角的「已保存」表示日记已写入所选位置，可在「设置 → 存储与同步」查看或更换保存位置。跨设备切换前，还需确认云盘客户端已完成上传和下载。

网页版和桌面版各自保存本地缓存。原先链接过 JSON 文件或同步目录时，可以在桌面版重新链接原位置。只保存在浏览器缓存中的内容，可以先在网页版导出 JSON，再在桌面版导入。

重新打包前运行 `npm ci`。准备 Inno Setup 6.3 或以上的 `ISCC.exe`、Electron Windows x64 发行 ZIP、`rcedit-x64.exe`、`katex@0.16.10` 和 `@highlightjs/cdn-assets@11.9.0` 的 npm 发布归档，以及 Excalidraw 对应版本的 `LICENSE` 文件。运行 `scripts/windows/build.ps1` 并传入 `-InnoCompiler`、`-ElectronZip`、`-ResourceEditor`、`-KatexArchive`、`-HighlightArchive` 和 `-ExcalidrawLicense` 路径。安装包输出到 `dist/windows-<版本>/`。

### Android 客户端

从 [GitHub Releases](https://github.com/luxinglong/gravilog/releases) 下载 Android 安装包（Android 11 或以上）。Galaxy Z Fold7 展开后，顶部提供个人菜单、保存状态、搜索和日历开关。正文与日历并排，收起日历可扩大写作区。折叠后自动保存草稿并进入只读信息流，可搜索、复制文字和查看图片。通过 [Android 铰链特征](https://developer.android.com/reference/android/content/pm/PackageManager#FEATURE_SENSOR_HINGE_ANGLE) 和三星 Fold 系列型号识别折叠设备。折叠设备的屏幕短边或窗口宽度不足 600 CSS 像素时进入只读模式，窄分屏也适用。普通手机仍可在单栏中编辑。

从 0.2.17 起，启动时会检查 GitHub 上的 Android 正式版。在「头像 → 设置 → 应用版本」点击「下载并安装」。如系统要求，请允许 Gravilog 安装应用并返回。应用会核对文件大小、SHA-256、包名、签名和版本，检查日记保存状态后提交系统安装。下载进度按实际字节显示，安装进度由 Android 提供。部分系统会要求确认安装，更新完成后可重新打开应用。旧版需先手动升级一次，覆盖安装即可，请保留原应用和数据。

内屏点顶部「仅阅览」可以收起输入法和编辑工具栏。仍可翻看日历、选取文字和查看图片。点「继续编辑」恢复输入，应用会记住上次选择的模式。

日记自动保存在本机。「设置 → 存储与同步 → 导入日记 / 导出备份」用同桌面端兼容的 JSON 格式交换数据。导入会替换当前本机日记，可先导出备份。

#### Android 1.0.0 · OneDrive 直连（试用）

首次使用前请先在手机和电脑分别导出备份，确认旧的 FolderSync 任务已传完，暂停该目录的双向同步。请先用日记目录的副本做一次双端测试，确认两端都能收到对方的改动。桌面版仍然通过本地 OneDrive 客户端同步，可能存在延迟。

1. 在「设置 → 存储与同步 → 连接 OneDrive」登录个人微软账号。1.0.0 正式安装包已内置 Gravilog 的公开客户端 ID，用户无需注册应用或填写 ID。登录密码只在微软登录页输入。
2. 在「选择日记文件夹」中浏览云端目录。若日记保存在系统文档目录下，请点「文档」，再进入日记文件夹，无需猜测目录的中英文名称。看到「已找到 diary.json」后点「连接此文件夹」。外置画布资源应放在同级 `resources/`。没有看到日记时，请核对账号和上传状态，点「刷新」重试。也可选择「手动输入路径」。首次打开需要联网。手机里已有另一份日记时，请先核对两份内容。
3. 首次完整读取后，应用会在手机私有存储中按账号和目录保存离线副本和草稿。之后可以离线打开、编辑和重启。输入停顿约 450 毫秒后保存本机草稿，停顿约 5 秒或离开编辑器时尝试上传。「待同步」表示修改还没有传到云端，请勿卸载或清除应用数据。
4. 回到前台或切换 Wi-Fi、移动网络、VPN 后，应用会主动检查云端版本。也可以点「立即同步」，或在正文顶部下拉到「松开同步」后松手。检查、上传、下载和应用更新时，左上角的四线标志会持续动起来，结束后恢复静止。应用关闭后不会在后台持续同步。
5. 「仅本机」表示当前显示手机副本，尚未确认云端版本。短暂断线后应用会自动重试，连续失败时逐步延长间隔。遇到 OneDrive 限流时会按服务端要求等待。可在「设置 → 存储与同步」查看错误详情。授权失效时请重新连接原账号。

此版本支持个人 OneDrive 新存储域名。如果提示传输地址异常，请只反馈错误文字，不要分享带有临时授权参数的下载或上传链接。

每次启动后首次写入前，应用会在所选目录创建并清理一个临时测试文件，检查 OneDrive 能否拒绝过期版本的写入。检查失败时保留草稿并暂停上传。检测到云端版本变化后，应用会比较上一次同步的内容、手机草稿和云端文件。可以判定互不重叠的段落修改、两端追加的不同普通段落和独立日程会自动合并。双方都修改同一段、删除与修改冲突、正文结构不明确时，请手动核对。双方修改同一日程时，保存合并版本前需选择保留的日程。合并后仍会检查版本。正文保持桌面端兼容的整份 JSON 格式，画布仍使用原有资源文件。

#### 手机目录同步（可选）

也可以继续使用 **FolderSync**。先在手机内部存储里创建 `Documents/Gravilog`。在 FolderSync 中登录 OneDrive，建立这两个目录的双向同步，并包含子文件夹。建议关闭同步删除和同步隐藏文件，双方都改过的文件选择「跳过」。首次下载完成后，在 Gravilog 中打开「设置 → 存储与同步 → 选择手机文件夹」，选择包含 `diary.json` 和相应 `resources/` 的手机目录。

Gravilog 会记住所选目录，打开应用后检查手机目录中的更新，也可以在正文顶部下拉，或手动点「设置 → 存储与同步 → 读取目录更新」。「已保存到手机同步目录」表示文件已写到手机，OneDrive 上传进度看 FolderSync。在另一台设备开始编辑前，等上一台同步完成。

#### 构建与微软应用注册

构建使用 JDK 17、Android SDK Platform 35、Build Tools 35.0.0 和 Node.js。运行 `npm ci`，再提供 `JAVA_HOME`、`ANDROID_HOME`、`GRAVILOG_ANDROID_KEYSTORE` 和 `GRAVILOG_ANDROID_KEY_PASSWORD`，用 `npm run package:android` 在 `dist/` 生成签名 APK。签名密钥的别名为 `gravilog`，后续更新同一应用时应沿用同一密钥。

默认构建使用 Gravilog 的微软应用注册。自行发行时，可在微软平台注册支持个人 Microsoft 帐号的应用。在「移动和桌面应用程序」平台中注册重定向 URI `app.gravilog.mobile://oauth2redirect`，并配置 Microsoft Graph 委托权限 `Files.ReadWrite`。构建时通过 `GRAVILOG_ONEDRIVE_CLIENT_ID` 覆盖默认的公开客户端 ID。显式设置为空字符串会保留首次连接时手动填写 ID 的功能。手机端使用系统浏览器和 PKCE 登录，成功授权后记住应用 ID。刷新令牌由 Android Keystore 中的密钥加密保存。发布前请先用测试 OneDrive 目录验证登录、画布资源和双设备编辑冲突。[微软应用注册说明](https://learn.microsoft.com/graph/auth-register-app-v2) [微软重定向 URI 说明](https://learn.microsoft.com/entra/identity-platform/how-to-add-redirect-uri)

### 网页版

安装 Node.js 后，在项目目录运行：

```bash
npm run serve
```

Windows 上也可以双击 `start-gravilog.bat`，macOS 上可以运行 `./start-gravilog.command --web`。

服务器会自动打开浏览器，默认地址为：

```text
http://127.0.0.1:8765/index.html
```

如果 `8765` 已被占用，服务会自动尝试 `8766` 到 `8779`，以终端显示的地址为准。按 `Ctrl+C` 可以停止服务。

直接用浏览器打开 `index.html` 也可以写作，但如果需要稳定使用“链接文件”能力，建议通过本地 HTTP 服务访问。

## 浏览器要求

建议使用 Chrome 或 Edge。

“链接文件”依赖 File System Access API，用于选择并持续写入本地 JSON 文件，适合把数据文件放在云盘同步目录中。Firefox 和 Safari 对该 API 的支持有限，可能只能使用本地缓存、导出和导入。

网页版首次加载需要联网获取：

- KaTeX
- highlight.js
- highlight.js 语言包

浏览器缓存后，后续加载会更快。

## 主要功能

- 看板支持待办、进行中、待验收和已完成。待验收不占进行中名额，可直接完成。跨列拖动遵守进行中上限，同列拖动的排序随日记保存。
- 复制正文到支持富文本的应用时保留标题层级、列表嵌套和起始编号。粘贴到纯文本框时，用 `##`、`-`、`1.` 等标记和缩进表示层级。
- Windows 和 Android 支持从外部粘贴富文本，保留标题层级、嵌套列表、表格、链接和常用强调样式。若来源只提供纯文本，可识别 Markdown 标题、列表和表格，以及用制表符分隔的多行表格。
- 在列表里粘贴同类列表时，新条目会插入当前层级。按 Tab 可缩进到上一项下方，按 Shift+Tab 可退回上一级。
- 从头像菜单打开「图书馆」。默认显示书柜，行列随藏书数量和窗口宽度调整。未分组的书柜有两排以上且至少六个可用书格时，会陈列大卫胸像和达摩像。悬停书脊可抽出书籍、预览封面，点击打开详情。点标题旁的「＋」可添加、导入或批量管理书籍。桌面端点击左上角的「图书馆」或按 `Esc` 可退出。
- 手机竖屏时，「＋」在底部预览栏右端，空书架时在提示下方。轻点左上角标题可搜索、筛选、切换视图或关闭图书馆。左右滑动底部预览可切换书籍，轻点封面或书名进入详情，写笔记或更新阅读状态。
- 选择「想读」「在读」「已读」或出版年份，书柜会高亮相符的书，其余书籍在原位变暗。两种条件可叠加，方向键和翻页按钮按高亮顺序浏览。切换到「列表」或「封面」只显示相符的书。选「全部」和「全部年份」可恢复完整书柜。
- 在图书馆按 `/`、`⌘F` 或 `Ctrl+F` 搜索。用左右方向键逐本浏览，在书架内用上下方向键换层，按 `Enter` 查看详情。浏览不会更改阅读状态，打开详情才会更新最近访问顺序。
- Android 和 Windows 可在头像菜单中打开「图书馆 → ＋ → 导入 EPUB」，选择一本或多本书，逐本核对后保存。Windows 也支持直接将文件拖入图书馆。每个文件最大 80 MB，应用在本机提取书名、作者、出版社、出版日期、ISBN 和封面，正文保留在原文件中。
- 富文本编辑：加粗、斜体、下划线、删除线、高亮、文字颜色。
- Markdown 快捷输入：标题、列表、引用、待办、代码块。
- 标题层级：通过 `#` 数量动态调整标题等级，Enter 和删除行为更接近普通编辑器。
- 待办事项：支持勾选完成，并在重新加载后保持状态。
- LaTeX 公式：输入 `$` 自动成对，再输入一次 `$` 可切换到块级公式。光标离开公式时渲染，点击公式或用方向键进入时在正文里直接编辑。
- 代码块：语法高亮、语言选择、粘贴整段代码、缩进和空块回退。
- 图片：插入、粘贴、压缩、对齐、缩放、预览。
- 点击工具栏中画布左侧的「图表」按钮，在 Mermaid、SVG、Markmap、D2 和 Vega-Lite 之间切换。同一窗口中各格式分别保留草稿，插入或保存时只使用当前格式。双击正文中的图表可重新编辑源码。
- SVG 支持直接粘贴源码或打开本地 SVG 文件，可预览静态图形和动画。支持 `animate`、`animateTransform`、`animateMotion` 和 CSS `@keyframes`。使用明确的时间偏移和时长，不支持事件触发、脚本或外部资源。
- SVG 动画支持播放、暂停、重播、循环、倍速和拖动时间轴。正文中的动画进入可视区域时自动播放，单击可放大并控制播放，双击可编辑源码。插入时的画面作为 PNG 封面，供打印、启用减少动态效果的设备及旧版客户端使用。桌面端和网页版可导出保留动画的 SVG 或当前帧的透明背景 PNG。
- Mermaid 模式支持输入源码并实时预览。点击或右键选择流程图节点，直接点选 8 组常用配色，也可调整填充、边框、文字颜色和字号，改动会写入源码的 `style` 行。渲染使用本地 Mermaid 11.15.0（见 `src/canvas/mermaid/LICENSE`），网页版请通过本地 HTTP 服务打开。
- Markmap 将 Markdown 标题和列表绘制为思维导图，使用纯文本标签。点击分支可折叠或展开，插入和导出时保留当前视图，重新打开时默认展开。
- D2 根据节点和连线生成静态架构图。Vega-Lite 使用 JSON 绘制数据图，数据直接写入 `data.values`，不加载外部链接和图片。
- 图表使用本地渲染组件。用 `npm run build:diagrams` 重新生成三个新增组件，依赖及许可见 `src/canvas/mermaid/engines/NOTICE.txt`。桌面端和网页版均可导出 SVG 和 PNG。
- Mermaid 制作幻灯片时，可选 PPT（28px）或大屏（36px）预设，在桌面端或网页版导出 SVG 或长边 3840 像素的白底 PNG。预设调整基础字号，单独设置的节点字号优先。不同图种对基础字号的支持有所差异。
- Excalidraw 画布：工具栏进入沉浸式绘图，保存为正文图片，支持再次编辑、复制粘贴为独立副本，以及拖拽移动到其他正文行。
- 表格：插入表格，增删行列，删除整表。
- 演示模式：展示选中内容，支持激光笔、自由书写和局部放大镜。
- 写作日历：从左下角头像菜单打开。选中日期可高亮当天写入的正文，关闭日历即清除高亮。日历显示写作日期和字数，农历显示在所选日期下方。打开日历后按 `1` / `2` / `3` / `4` 切换日 / 周 / 月 / 年，方向键选日期，`Enter` 打开当天。已有的旧日程可在日视图查看。
  - 日历在窗口右侧打开，也可固定于右侧。日视图显示 24 小时时间轴和当前时间，00:00–06:00 默认折叠。
  - 选中一天会高亮当天写入的正文。悬停文字或在触屏上轻点，可查看写作日期。同一段中跨天补写的文字按各自的日期显示，早期未记录日期的文字显示为「写作日期未知」。
- 深色模式。
- 撤销 / 重做。
- 本地自动保存。
- 可选链接 JSON 文件进行手动备份和云盘同步。

## 数据保存

Gravilog 仍能读取旧版 v1 数据格式：

```json
{
  "doc": "<html>editor content</html>",
  "dates": [],
  "stats": {},
  "todos": {},
  "savedAt": "2026-05-17T00:00:00.000Z"
}
```

2.0.1 原生客户端把已校验的分片缓存在本机 SQLite 中，桌面端同时保存回收所需的索引历史。数据库不参与云盘同步。浏览器本地缓存仍使用 `localStorage` 和 IndexedDB，以降低编辑器改动风险。导出和单文件写入时，Gravilog 会写出 v2 单文件结构：

```json
{
  "version": 2,
  "blocks": [
    {
      "id": "legacy_001",
      "type": "legacy-html",
      "html": "<html>editor content</html>"
    }
  ],
  "assets": {},
  "calendar": {
    "todos": {}
  },
  "stats": {
    "dailyChars": {},
    "editDates": []
  },
  "meta": {
    "schemaVersion": 2,
    "savedAt": "2026-05-17T00:00:00.000Z"
  }
}
```

当前导出和链接文件会按顶层 DOM 拆成 `html`、`table`、`code`、`image` 等 block；旧数据仍可作为 `legacy-html` 读取。图片 data URL 会从正文 HTML 中抽到 `assets`，读取时再回填给当前编辑器。

Excalidraw 画布作为 `type: "excalidraw"` 的图片资源保存，正文图片节点通过 `data-canvas-id` 关联资源，并通过 `data-canvas-scene` 支持再次编辑。导出 JSON 会尽量保持自包含，便于手动备份和跨设备恢复。

当通过“链接目录”使用云盘同步目录时，Gravilog 会在目录下维护：

```text
diary.json
resources/
  canvas_xxx/
    preview.png
    scene.excalidraw.json
```

目录模式下 `diary.json` 只记录 `resources/...` 路径，读取、导入和冲突合并时会自动从资源目录水合预览图和 scene；保存时会清理不再被当前日记引用的孤立 `resources/canvas_*` 目录。

更多说明见 [重构设计文档](docs/REFACTOR_DESIGN.md) 和 [备份与恢复策略](docs/BACKUP_AND_RECOVERY.md)。

## 当前工程结构

```text
gravilog/
  index.html
  src/
    calendar/
      calendar.js
    core/
      boot.js
      date-bootstrap.js
      state-shell.js
    canvas/
      canvas.js
      excalidraw-app.jsx
      excalidraw.bundle.css
      excalidraw.bundle.js
    editor/
      editor-richtext.js
    presenter/
      presenter.js
    storage/
      conflict.js
      file-store.js
      indexed-db.js
      local-store.js
      schema.js
      storage-sync.js
    styles/
      base.css
      calendar.css
      dark.css
      editor.css
      main.css
      presenter.css
      storage.css
      toolbar.css
    ui/
      controls.js
      events.js
  scripts/
    build-canvas.mjs
    check-js-syntax.cjs
    package-macos.mjs
    serve-static.cjs
    windows/
  desktop/
    main.cjs
    Gravilog.icns
  docs/
    BACKUP_AND_RECOVERY.md
    REFACTOR_DESIGN.md
  tests/
    e2e/
    *.test.js
  README.md
  package.json
  start-gravilog.bat
  start-gravilog.command
```

职责划分：

- `index.html`：页面骨架、静态 DOM、图标符号、外部 CDN 资源引用。
- `src/styles/main.css`：样式入口，汇总各领域 CSS。
- `src/core/*`：启动顺序、全局状态、撤销重做和早期初始化。
- `src/canvas/*`：Excalidraw 画布入口、沉浸式编辑器封装、正文图片节点、复制粘贴和拖拽移动逻辑。
- `src/editor/*`：富文本编辑器、Markdown、代码块、公式、图片和表格逻辑。
- `src/presenter/*`：演示模式逻辑。
- `src/ui/*`：颜色选择器、弹窗、工具控件和静态 DOM 事件委托。
- `src/storage/*`：schema/migration、本地缓存、文件链接、IndexedDB、同步和冲突处理。
- `src/calendar/*`：日历导航、农历和写作统计渲染。
- `scripts/build-canvas.mjs`：打包 Excalidraw React 入口为浏览器可直接加载的 bundle。
- `desktop/main.cjs`：macOS 客户端窗口和本地资源入口。
- `scripts/package-macos.mjs`：把共享前端和运行时打包成 macOS 应用及安装镜像。
- `scripts/windows/`：生成 Windows 客户端和安装程序。
- `scripts/serve-static.cjs`：网页版的 Node 静态文件服务器。
- `tests/*`：存储单元测试和编辑器端到端回归测试。

## 开发命令

```bash
npm run serve
npm run lint
npm test
npm run test:e2e
npm run package:mac
```

说明：

- `npm run lint` 会检查 JavaScript 语法。
- `npm test` 会运行 Vitest 单元测试。
- `npm run test:e2e` 会运行 Playwright 端到端测试，需要可用的浏览器环境。
- 在 macOS 上装好 Xcode 命令行工具并运行 `npm ci` 后，`npm run package:mac` 会在 `dist/` 生成 Apple 芯片应用和 `.dmg`。

## 重构状态

已完成：

- 从 `index.html` 拆出应用样式到 `src/styles/main.css`，并继续拆分为 `base/editor/toolbar/presenter/calendar/storage/dark` 等领域文件。
- 从 `index.html` 拆出应用脚本，并按 `core/editor/presenter/ui/storage/calendar` 拆分。
- 保留 classic script 加载方式，保证现有内联事件和全局函数调用兼容。
- 将静态 HTML 上的 `onclick` / `onchange` / `onkeydown` 迁移为 `data-action`、`data-change-action` 和事件委托。
- 新增 `src/storage/schema.js`，提供 snapshot 归一化、迁移和 v2 写出入口。
- 新增本地缓存、IndexedDB、文件读写和冲突处理模块。
- 导出和链接文件写入升级为 v2 单 JSON 文件结构。
- 图片 data URL 从正文 HTML 中迁移到 `assets`。
- 新增 Excalidraw 画布集成，支持正文图片化保存、再次编辑、复制粘贴、拖拽移动、目录资源外置、导入水合和孤立资源清理。
- 编辑器渲染入口改为 block 级遍历，输入时优先轻量重渲染当前活动块。
- 撤销栈改为 snapshot 结构，并在链接文件或导入文件后重置历史基线。
- 新增 Vitest、Playwright、lint、format 工具链。
- 新增备份与恢复策略文档。

下一阶段建议：

- 将 classic script 迁移到 ESM 模块。
- 继续把运行时编辑器从单个 `contenteditable` 迁移到真实 block DOM。
- 将撤销栈从 block snapshot 继续推进到 block diff 变更记录。
- 让图片工具栏和插入流程直接操作 `assets` 引用。
- 扩展 Playwright 覆盖导入、导出、日历和关键编辑器流程。

## 开发原则

- 输入流畅度是第一优先级。新增功能应避免在逐字输入和中文组词时遍历全文、强制排版或同步写盘。改动编辑器时同时验证长日记输入、撤销和草稿恢复。
- 保留单文件数据理念。
- 优先兼容已有用户数据。
- 每一步重构都尽量保持可运行、可回退、可验证。
- 不为拆分而拆分，优先拆出存储、编辑器、日历这类高变化领域。
- 在引入框架或构建工具前，先让现有原生实现拥有清晰边界。
