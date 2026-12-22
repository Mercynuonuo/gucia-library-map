# 随行地图的实现与验证

[返回使用说明](README.md) · [原地图](../README.md)

扩展只在 Windows 客户端运行。入口是 [src/main.rs](src/main.rs)，原地图仍可独立在浏览器中运行。以下实现针对 Gucia Library v1.0.2 的接口，底图为 6144 × 4096。

## 代码导览

| 要检查的行为 | 主要文件 |
| --- | --- |
| 进程、绑定、双屏、窗口与快捷键 | [main.rs](src/main.rs)、[windows.rs](src/windows.rs)、[settings.rs](src/settings.rs)、[controls.rs](src/controls.rs) |
| 请求调度、操作分发、界面状态 | [app.rs](src/app.rs)、[commands.rs](src/app/commands.rs)、[presentation.rs](src/app/presentation.rs) |
| 小地图截取和匹配 | [reader.rs](src/reader.rs)、[reader.py](worker/reader.py)、[vision.py](worker/vision.py) |
| 推荐、方向、有效期、单点锁定 | [tracking.rs](src/tracking.rs)、[pointer.js](ui/pointer.js) |
| 原地图接口、筛选和收录 | [assets.rs](src/assets.rs)、[shell.rs](src/shell.rs)、[adapter.js](ui/adapter.js) |
| 单双屏提示、导航条和按住展开 | [display.rs](src/settings/display.rs)、[hud.rs](src/hud.rs)、[hold.rs](src/controls/hold.rs)、[peek.rs](src/windows/peek.rs)、[display.js](ui/display.js)、[hud.js](ui/hud.js) |
| 置顶小窗与布局预览 | [布局](src/hud/mini.rs)、[预览生命周期](src/app/mini.rs)、[交互](ui/mini-editor.js) |
| 游戏浮窗、点图和自定义键位 | [overlay.rs](src/overlay.rs)、[card.js](ui/card.js)、[keys.js](ui/keys.js) |
| 权限检测、授权和当前展开键 | [compat.rs](src/windows/compat.rs)、[bridge.rs](src/bridge.rs)、[独立助手](tools/compat.rs) |
| 目录选择、运行环境与发布 | [paths.rs](src/paths.rs)、[runtime.rs](src/runtime.rs)、[package.py](tools/package.py)、[build.rs](build.rs) |
| 在线缓存、手动换图、版本检查 | [updates.rs](src/updates.rs)、[updates.py](worker/updates.py)、[media.rs](src/updates/media.rs)、[maps.rs](src/app/maps.rs)、[updates.js](ui/updates.js) |
| 程序更新源、校验和重启 | [sources.rs](src/program/sources.rs)、[program.rs](src/program.rs)、[upgrade.rs](src/app/upgrade.rs)、[release.py](worker/release.py)、[swap.py](worker/swap.py)、[program.js](ui/program.js) |
| 存档升级、启动进度、程序标识 | [profile.rs](src/profile.rs)、[startup.rs](src/windows/startup.rs)、[identity.rs](src/identity.rs) |

## 地图接入

- WebView2 使用本地协议加载文件，不监听 TCP 端口。`desktop.html` 管理工具栏、状态栏和设置。`iframe` 加载仓库现有的 `index.html`，使用原页面自己的 CSS、数据和脚本。
- 仅在桌面版运行时，[ui.js](ui/ui.js) 在地图框架内加载 `pointer.css`、`pointer.js` 和 `adapter.js`。它们添加不接收鼠标的 Leaflet 图层、方向提示及地表点右键操作。左键详情、图层、路线、图片查看器和进度管理沿用原站。
- 地图侧依据 `markerArchive`、`markerRecords` 和 Leaflet 图层构建候选快照。`shell.rs` 只接受本地页面发来的约定消息，并限制每种窗口可以发出的命令。原站升级时应重点检查上述对象、`saveProgress()`、`openLightbox()` 和地图状态事件。
- 坐标统一使用底图左上角为原点、向右为 x、向下为 y 的像素坐标。由 Leaflet 的 `[lat, lng]` 转换为 `(lng, 4096 - lat)`，绘制时再变换回去。

## 在线与本地地图

1. 首选用户记住的目录，再检查 EXE 本身所在目录及旁边的 `Gucia-Library-Web`、`gucia-library-map` 等常见目录。首次无可用地图时，从 [GitHub Releases](https://github.com/Mercynuonuo/gucia-library-map/releases/latest) 选择正式版。地图更新只管理原作者发布的资源。
2. 在线版通过原仓库树清单固定版本。下载核心网页、脚本、样式、图标与底图，逐文件核对长度和 Git 对象标识。v1.0.2 实测初次写入 119 个文件，共 9,329,935 字节，包含本地媒体清单。原作者在线部署禁止嵌套框架，随行地图直接加载公开发布的原版文件。网页和浮窗共用本地协议及同一版本的目录。
3. 仅程序管理的在线目录可按需加载 `assets/screenshots/`、`assets/audio/`、`assets/intro/` 下的清单文件。同一资源并发请求合并，最多同时处理三个缓存缺失请求。已缓存的资源直接读本地文件。未选择在线版的自有目录始终只读。
4. 普通启动时检查距上次尝试是否已满 24 小时，手动检查不受限制。`map-updates.json` 保存开关、检查时间、最近发布信息及上一份地图路径。网页只能发预定义动作。下载时重新查询正式发布，拒绝变更的标签或摘要。完整网页包在解压前校验 GitHub 提供的 SHA-256，并限制文件名、链接类型、压缩包长度、文件数及展开大小。
5. 下载写入 `maps/` 内独立目录。原窗口切换来源，重载地图、浮窗与定位，保留存储来源和游戏绑定。网页提交首份点位快照且定位进程就绪后才原子替换 `map-folder.txt`。网页报错、无响应或启动超时会尝试恢复旧目录。已提交版本可手动切回。切换目录不回滚玩家进度。

资源请求会包含对应的资源路径。定位图像、用户按键、坐标、备注及进度不会传入下载任务。更新进程与定位进程相互独立。`--demo` 和 `--self-test` 只用本地原版文件，建议提供完整目录。

## 程序发布与更新源

程序更新只在玩家版 EXE 的正式模式可用。程序源和地图源相互独立。为避免把原作者的地图包误作程序升级，首次运行没有默认程序源。玩家可以在「随行设置 → 程序更新」选择来源。修改配置无需重新编译。

默认用户配置文件位于 `%LOCALAPPDATA%\GuciaLibrary\Companion\program-sources.json`，可在随行地图退出后使用 UTF-8 编辑。以下示例只展示格式，发布前请换成自己的地址。

```json
{
  "active": "",
  "sources": [
    "https://downloads.example.com/companion/latest.json",
    "owner/companion"
  ],
  "automatic": true
}
```

- `active` 为空时关闭程序检查。已选中的地址使用相同的格式。`sources` 是可切换的地址列表。`automatic` 控制启动检查，24 小时内最多自动尝试一次。保存活动源后立即检查一次。选中某一源时只访问该源，失败后由玩家选择是否切换。
- 发行者可在 EXE 旁放同名文件预置候选列表。有个人配置时始终以个人配置为准。旁置文件的 `active` 和 `automatic` 不会生效，首次启用仍需在窗口确认。`program-updates.json` 单独缓存该源的最近检查结果。切换源后清除上个源的版本、说明、摘要与时间。
- **GitHub 发布**使用公开仓库 `owner/repo` 或完整 HTTPS 仓库网址。以首个公开版本为例，创建 `v0.1.1` 的正式 Release，上传 `Gucia-Companion-v0.1.1-windows-x64.zip` 和 `SHA256SUMS.txt`，使用 [Releases API](https://docs.github.com/en/rest/releases/releases#get-the-latest-release) 的最新正式版和附件摘要。发布正文用作纯文本更新说明。没有 SHA-256 的附件将被拒绝。
- **独立 HTTPS 发布**可使用静态服务器、对象存储或 CDN。先上传版本化 ZIP，最后再把同一构建的 `latest.json` 放到同一目录。建议清单短缓存，ZIP 使用版本化长缓存。填写清单直链或目录地址，后者自动补全 `/latest.json`。使用公开、无查询参数、无需登录和重定向的 HTTPS 地址。下载地址只由确认过的目录和校验过的文件名组成。此路径不调用 GitHub API。
- 清单由 `tools/package.py` 自动生成。`schema` 固定为数字 `1`，`version` 使用 `v主版本.次版本.修订号`，`asset` 是附件文件名，`size` 为字节数，`sha256` 为 64 位小写十六进制摘要，`notes` 是更新说明。首选打包生成的 ZIP。也接受同名版本化 EXE、`随行地图.exe` 或 `gucia-companion.exe`，摘要和大小必须对应实际附件。附件与解压后的 EXE 均限制为 256 MiB。

### 下载、验证与恢复

1. WebView 只发起请求，更新说明按纯文本呈现。变更程序源和安装程序会分别显示 Windows 原生确认框，默认选「否」。下载前再次查询版本、附件名与摘要，拒绝已变化的发布、同版本和降级。使用管理员权限启动的实例会拒绝安装。
2. 进程在 EXE 旁的独立临时目录校验附件大小和 SHA-256。ZIP 只读取根目录唯一的 `随行地图.exe`。检查 x64 PE 格式，Rust 再次计算摘要并核对 Windows 版本资源中的应用标识和版本。摘要与版本资源无法证明发布者身份，发布时应明确说明签名状态。
3. 安装进程从父进程句柄获取目标位置并备份旧文件。Rust 等待收录、地图详情、编辑和校准结束，保存设置后才发出安装指令。安装进程等父进程正常退出，在同一文件系统替换原 EXE，并以原文件名重启。校验失败或取消下载时不替换文件。
4. 新版的初次启动需要地图页面与定位进程均就绪，再通过专用管道报告版本。等待期间推迟按键助手询问。新版未能启动或超时会尝试还原旧 EXE 并重新打开。文件若被外部改写，将保留备份并提示检查。此恢复只涉及程序文件，升级前仍建议用原地图导出存档。

## 从一帧小地图到玩家位置

1. **选择窗口**。自动绑定检查可见窗口的标题、`UnrealWindow` 窗口类和 `SilverPalaceClient-Win64-Shipping.exe` 文件名。手动绑定由用户选择前台窗口。Rust 将窗口句柄、进程 ID、校准参数和本轮追踪编号传给 Python。
2. **截取与检查**。工作进程只截小地图矩形，截取前后都核对前台窗口、进程和客户区。状态改变就丢弃该帧。默认 2560 × 1440 画面上的圆心为 `(255, 189)`，直径 216 像素。自定义校准保存相对位置与比例。
3. **方向与遮罩**。归一化为 216 × 216 灰度图。中心箭头通过多角度模板和相邻分数插值估计方向。只用半径 23 到 99 像素之间的环状区域匹配地形，避开箭头、边框和部分图标。箭头方向不明确时不输出定位。
4. **全局与局部搜索**。对半分辨率底图建立 RootSIFT 特征与 FLANN 索引。已有定位时优先搜索上一位置附近的原分辨率局部图块，局部失败回到全图。估计位置不读取资源编号、资源坐标或截图文件名。
5. **几何复核**。用 RANSAC 拟合带旋转和缩放的相似变换。校验内点数量、占比、分布范围、比例和边界，再对齐底图并计算环形区域灰度相关性。通过后将圆心投影到底图，结合箭头得到顺时针、正北为零的朝向。

全图搜索和局部追踪的思路参考 [RocMapTracer-sift-LoFTR](https://github.com/Y4n9Ch/RocMapTracer-sift-LoFTR)。这一版使用 OpenCV 的 CPU 实现，不依赖该仓库的脚本、地图或神经网络权重。

## 更新与收录校验

- 定位进程异常退出、启动超过 40 秒或单帧超过 5 秒时，清空候选卡片，按 1、2、4、8、16、30 秒间隔重试。连续健康运行 15 秒后重置重试计数。重启后忽略旧进程迟到的帧与退出事件。手动「重启定位」立即重建进程。
- 自动推荐在距离接近时保留当前点。新候选连续两帧领先超过当前距离的 25% 或 3 个底图像素中较小者时切换，领先至少 8 像素时立即切换。手动锁定、筛选变化和重新定位独立处理。

- 正式版的请求间隔下限为 45 ms，一次最多等待一帧。局部匹配后，圆盘内像素完全相同时最多复用 350 ms。界面上的 Hz 来自最近最多 30 次成功定位，ms 是请求到收到结果的耗时。实际刷新频率取决于画面和设备负载。
- `generation` 表示当前追踪轮次。变更窗口、筛选或重新校准时，旧轮次结果失效。超过 800 ms 的帧不用于实时收录。定位中断时可保留上次位置供参考。
- 只从已显示、已核实、未收录的普通地表点中按平面距离推荐。排除室内、范围型线索和待核实点。右键只处理可见点位本身，手动目标按 ID 重查，隐藏或收录后恢复自动推荐。
- 同一目标须连续三帧满足距离与连续性条件才能显示卡片。页面在渲染后回报 `offered`。Rust 核对编号、轮次和显示状态后才允许快捷收录。切回桌面地图时，可限定保留刚显示的同一张卡片最多 10 秒。
- `revision` 标识原地图点位快照。写入前再次核对快照、可见性、锁定对象和存储状态，通过原站 `saveProgress()` 保存。失败时提示检查进度。撤销栈只在当前窗口内存中维护，其他进度变更会清空它。

## 导航与置顶小窗

- 物理显示器数量用于恢复布局。提示方案独立选择，自动模式按显示器数量自动切换，也可以手动指定。单屏默认开导航和按住地图，双屏默认都关闭，沿用已有资源卡。旧配置反序列化时补齐两套默认方案和新增键位。
- 只为需要导航或按住地图的游戏配置创建一个被动窗口。它和现有 WebView2 共用环境，常驻条与展开图复用这个窗口。窗口通过 Windows 样式禁止激活、允许鼠标穿透，并按小地图校准矩形避让截图区域。关闭两项后释放该窗口。
- 置顶小窗单独按需创建，两种方案默认关闭。与展开地图共用定位快照、筛选、图块通道和 Canvas 实现，无需额外截屏或重复加载 Leaflet。实际游戏窗口始终使用置顶、禁止激活和鼠标穿透样式。定位失效、切出游戏、展开地图及放大参考图时收起，关闭功能或更换底图时释放。
- 布局预览在单独的临时窗口内接收鼠标，未定位时只在预览显示示例。保存仅更新打开预览时的方案，启用状态由设置开关管理。位置以游戏客户区内可移动范围的千分比保存，尺寸根据客户区等比例调整。显示时优先避开校准区域、导航条和资源卡，必要时临时缩小或隐藏，不改写保存值。
- 展开图使用 Canvas。隐藏的地图窗口通过本地同源 `BroadcastChannel` 发送 Leaflet 已解码底图的 896 × 768 局部像素。接近缓存边缘时才请求下一块，收起 15 秒后释放缓存。传输内容来自仓库底图，不含游戏截图。导航条按玩家朝向显示相对转角，展开图按正北绘制玩家、目标、周边点和屏外目标指示。
- 展开键只在已绑定游戏位于前台且当前方案开启该功能时注册。窗口失焦、校准、改键和关闭功能都会结束展开。定位丢失时撤掉地图，只在按住期间显示等待提示。关闭附近资源卡或展开地图会清除旧卡片确认，防止对未显示的目标快捷收录。
- 展开键优先使用物理按下和松开事件，也能通过键盘状态识别按住。游戏与地图权限不同等情况下，[GetAsyncKeyState](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-getasynckeystate) 可能始终返回零。此时若没有物理事件，随行地图通过 [RegisterHotKey](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-registerhotkey) 让自己的地图窗口接收重复通知，按系统键盘延迟和重复速度估计松开时间。其他动作仍为单次触发。任何时候都不向游戏发送输入。

## 窗口、输入与数据

游戏卡片使用不抢焦点的窗口。页面将图片相对位置和尺寸按 `devicePixelRatio` 转成物理像素，Rust 再转换为屏幕坐标。浮窗默认穿透，只有可操作的图片区域可以接收点击。

游戏可能自行处理 Alt。指针已可见或游戏已放开自绘鼠标时，移入图片即可启用点击。只在绑定窗口位于前台时按需接收设备事件。展开功能只处理指定键和修饰键，尽量只订阅键盘。点图开启且图片有效时同时订阅鼠标，看图仅处理左右 Alt 和鼠标左键。收起资源卡时保留正在使用的展开键，避免漏掉松键。原生按钮和设备事件可能来自同一次按下，150 ms 内去重。切走游戏或关闭功能后恢复原输入过滤。不会保存按键、指针轨迹或截取的画面。

工作进程通过标准输入输出交换 JSON，图像留在本机进程内。扩展不读取游戏内存、不注入游戏、不发送游戏操作。定位只能说明平面邻近关系，不能判断楼层、路线可达性或是否已拾取。

| 环境变量 | 用途 |
| --- | --- |
| `GUCIA_HOME` | 指定桌面配置目录。演示使用其中的 `demo/` 和临时浏览器会话 |
| `GUCIA_PYTHON` | 仅开发构建可指定解释器。默认依次尝试 `desktop/.venv/Scripts/python.exe` 与系统 `python.exe`。发布构建始终使用自带的解释器 |
| `GUCIA_SOFTWARE_RENDERING` | 设为 `1` 可选用软件渲染，用于排查显示异常 |
| `GUCIA_MAP_ROOT` | 固定完整的本地地图目录，禁用在线更新和换目录。定位进程使用相同底图 |

默认配置目录固定为 `%LOCALAPPDATA%\GuciaLibrary\Companion`。首次升级在旧实例退出后对旧 `local/rust` 的 WebView2 本地存储做临时快照，只从随行地图来源读取 `game_map_*`、`sp_*` 和 `silver_follow_zoom`。目标已有档案时保留目标。空的正式存储由 `ui/init.js` 写入并逐项复核，确认后将 `initial-map.json` 改名为 `initial-map.imported.json`。使用 `GUCIA_HOME` 时跳过自动迁移。跨浏览器请使用原版进度管理的 JSON 导出和导入。正式配置、截图预览、日志、虚拟环境和构建产物不进入 PR。

## 按键兼容模式

1. 绑定时核对游戏进程名，通过 [GetTokenInformation](https://learn.microsoft.com/windows/win32/api/securitybaseapi/nf-securitybaseapi-gettokeninformation) 读取进程令牌的 `TokenElevation`。仅当白银之城已提升、随行地图未提升、当前方案允许展开且已设置按键时才提示。无法确认权限、演示和普通开发构建都不提示。
2. 每次绑定自动询问一次，默认选「否」。取消后可以通过随行设置手动重试。网页不能指定助手路径、参数或跳过原生确认。只有玩家选「是」后才会把内嵌助手释放到本次独立目录，核对内容、锁定文件并调用 [ShellExecuteExW](https://learn.microsoft.com/windows/win32/api/shellapi/nf-shellapi-shellexecuteexw) 请求 Windows 授权。地图、WebView2 和 Python 沿用普通权限。
3. 助手核对游戏进程名和两端存活状态。主程序读取 PE 版本资源中的内部名称、原始文件名和产品版本，允许用户更改 EXE 文件名。这是兼容性校验，不等同于发行者签名。按两端 PID 和会话随机标识打开本机共享内存。通信区只有两个 32 位整数，一个传递当前展开键、修饰键和绑定代次，另一个回传相同代次及按住状态。助手再次验证允许的组合。
4. 助手在游戏前台约每 16 ms 采样，闲置时每 75 ms 检查退出条件。切出或改键后旧回复失效，80 ms 无有效回复也会收起。关闭功能、清空展开键、解除绑定、关闭游戏或地图后助手退出。正常退出时清理本次助手。无后台服务、自动启动或按键日志。

## 打包与发布

在 x64 Visual Studio 开发者 PowerShell 内按[源码构建](README.md#从源码构建)准备环境。`tools/package.py` 读取锁定的 Cargo 依赖和 Python 虚拟环境。首次构建从 [Python 3.13.17 发布页](https://www.python.org/downloads/release/python-31317/) 下载 Windows x64 嵌入包并验证 SHA-256。缓存位于 `target/portable/`。

- 使用 `cargo build --locked --release --bin gucia-compat` 先生成小型原生助手，随后启用 `portable` 构建主程序。助手与 Python 运行环境直接嵌入主程序。版本和图标由构建脚本与 Windows SDK 的 `rc.exe` 生成。
- 定位运行环境在首次启动时按内容摘要缓存在配置目录的 `runtime/` 子目录。校验每个文件的长度和 SHA-256，损坏文件单独修复。解释器使用独立的 `python313._pth`。原地图路径、桌面配置路径和运行环境路径独立，原地图目录只读。
- 发布前同步更新 `Cargo.toml` 的版本和 [更新说明](tools/RELEASE.md)，刷新 `Cargo.lock`。脚本在隔离目录中运行 `随行地图.exe --self-test`，使用本地 LP0910 截图完成一次定位，并检查程序更新模块。随后输出 `target/dist/随行地图.exe`、版本化 ZIP、`latest.json` 和 `SHA256SUMS.txt`。ZIP 只含一个 EXE、快速说明及许可文件，原版数据、截图、存档和日志不参与打包。
- PR 仅提交 `desktop/` 源码和文档。准备公开发行时，将 ZIP 与校验文件作为 [GitHub Releases 附件](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases)，说明所需地图版本、WebView2、可选 UAC 和实际签名状态。打包流程不会上传任何文件。

## 验证

按[首次运行](README.md#首次运行)准备环境后，在 `desktop/` 中执行。每条 Windows 窗口测试单独运行，避免共享同一事件循环。

```powershell
cargo fmt --all -- --check
cargo clippy --locked --release --all-targets -- -D warnings
cargo test --locked --release
.\.venv\Scripts\python.exe -m unittest discover -s worker -v
cargo test --locked --release smoke::shared_windows -- --ignored --nocapture
cargo test --locked --release smoke::hud::single_screen_hud -- --ignored --nocapture
cargo test --locked --release mini_layout_editor -- --ignored --nocapture
cargo test --locked --release smoke::map_collect_undo -- --ignored --nocapture
cargo test --locked --release recovers_and_changes_map -- --ignored --nocapture
cargo test --locked --release program_update_controls -- --ignored --nocapture
# 以下测试需先完成打包。HTTPS 测试使用本机回环地址并要求 PATH 中有 openssl
.\.venv\Scripts\python.exe -B .\tests\https-release.py
$env:GUCIA_PACKAGE = "1"
$env:GUCIA_RUNTIME = (Resolve-Path .\target\portable).Path
$env:GUCIA_COMPAT_BIN = (Resolve-Path .\target\release\gucia-compat.exe).Path
cargo test --locked --release --features portable --bin gucia-companion replaces_a_copy -- --ignored --nocapture
Remove-Item Env:GUCIA_PACKAGE, Env:GUCIA_RUNTIME, Env:GUCIA_COMPAT_BIN
# 以下测试联网读取原仓库，使用临时存档
cargo test --locked --release loads_online_map_and_photo -- --ignored --nocapture
```

| 测试 | 核对内容 |
| --- | --- |
| Rust 单元测试 | 原站 HTML、JS、CSS 响应字节，资源路径限制，距离和朝向，过期帧，锁定，跨屏布局，配置兼容及点击边界 |
| 兼容模式 | 权限组合、拒绝与手动重试、助手文件校验、独立进程通信、自定义键、释放修饰键、旧状态过期、切出和退出。自动测试不请求管理员权限 |
| [视觉回归](worker/test_vision.py) | 七张带可用小地图的仓库截图，全局搜索和局部重定位，空白画面、非箭头、前台变化及缓存失效。这是固定样本回归，不代表所有游戏场景的识别率 |
| [独立浮窗](src/smoke/overlay.rs) | MB0802 点图，Windows 点击范围，左右 Alt，无 Alt 信号时的指针移入、移出及收起，重复事件去重 |
| [在线地图](src/smoke/online.rs) 与 [更新校验](worker/test_updates.py) | 首次加载、延迟取图、实际 WebView2 界面、正式版选择、拒绝改动的发布信息、下载失败、摘要和归档路径检查 |
| [程序更新](src/program/tests.rs)、[界面](src/smoke/program.rs)、[发布包校验](worker/test_release.py) | 空配置、切换来源、检查节流、取消、纯文本说明、独立站点、摘要与版本拒绝 |
| [进程交接](src/program/tests/handoff.rs) 与 [HTTPS 测试](tests/https-release.py) | 临时程序改名后实际替换、失败回退、保留测试配置。临时 HTTPS 服务验证证书、拒绝跳转和真实 ZIP 下载 |
| [更换地图与故障恢复](src/app/stability.rs) | 模拟进程退出和单帧超时，验证重启、位置与原页面同步切换、损坏网页回退、旧进程消息失效 |
| [单屏浮层](src/smoke/hud.rs) | 物理键事件与 Windows 窗口快捷键消息两条路径、后台设备订阅、原版地图隐藏时跨窗口读取底图、地图远距离换位、失去定位、回到导航条、透明度和鼠标穿透样式 |
| [置顶小窗](src/app/mini/tests.rs) | 独立预览、拖动、滚轮与手柄缩放、遮挡识别区时阻止保存、调整透明度及范围、保存与取消。单屏浮层测试同时检查小窗窗口样式、图块加载和展开避让 |
| [地图交互](tests/map-flow.js) | 原地图详情、图层、室内与待核实视图、锁定和改锁、收录与撤销、过期写入、看图、切换单双屏方案、关闭提示和快捷收录、改键、恢复默认和导出 |

窗口测试使用 `target/preview/` 下的独立配置与预览，不需要对真实游戏发送输入。实机复测还应确认游戏前台自动绑定、双屏位置恢复、转向、鼠标移入图片亮边、放大和收起，以及切走游戏后停止截取。

从仓库根目录核对原文件时，可以用以下命令检查相对 PR 基线的已跟踪差异，并单独列出未跟踪文件。

```powershell
git diff --exit-code origin/main -- . ':(exclude)desktop'
git diff --cached --exit-code origin/main -- . ':(exclude)desktop'
git status --short --untracked-files=all
```
