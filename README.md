# Gucia Library · 白银之城全收集地图

**永久免费 · 无需会员或激活码**　[作者发布页 · Hyperlayer](https://github.com/Mercynuonuo/gucia-library-map)

哈喽，各位侦探好！我是五号，Gucia Library 的创作者。

我做了这款《白银之城》全收集地图工具，想帮大家少绕点路、少漏几个宝箱。你可以对照实机截图找点位，跟着萤火虫一路探索，找到一个就勾掉一个。每个区域还差多少，打开地图就知道啦！

这是一款非官方玩家工具。收集进度保存在当前浏览器里，换设备前记得先在地图设置中导出进度，再到新设备上导入。

下载玩家包后，请完整解压并保留目录结构，用浏览器打开 `index.html`。

在「设置 → 进度管理 → 本地历史备份」可恢复更新、导入、重置或恢复操作之前的进度和备注，最多保留 5 份。同一浏览器能读到原存档时才可自动备份。重新解压、更换网址或清理浏览器数据前，请先导出 JSON，保存在地图文件夹之外。导入会跳过已下线的点位，并保留文件中未包含的点位状态。

开启「探索 → 坊间流言」，点击地图标记即可查看详情。金色虚线框是参考范围，不代表精确位置或楼层。同一范围内的流言可分别勾选。

打开「设置 → 地图显示 → 只显示待确认点位」，可单独查找仍待核实的地面和下水道点位。点击「返回主地图」或启动路线指引即可退出。两个视图分别统计进度，导出时保存在同一份文件中。

## Gucia Library · Silver Palace Complete Collection Map

**Always free. No paid membership or activation code required.** [Get the map from Hyperlayer on GitHub](https://github.com/Mercynuonuo/gucia-library-map)

Hello, Detectives! I’m Wuhao (五号), the creator of Gucia Library.

I made this map to help you spend less time backtracking and find more treasure chests in *Silver Palace*. Use in-game screenshots to spot each location, follow the firefly along a route, and check off each find as you go. The map shows you how many items you’re still missing in each area.

Gucia Library is an unofficial, fan-made tool. Your progress is saved in the browser you’re using. Before switching devices, export your progress from the map settings, then import it on your new device.

After downloading the map, extract all the files and keep the folder structure intact. Then open `index.html` in your browser.

**Settings → Progress → Local backups** keeps up to five snapshots from before updates, imports, resets and restores when the browser can still read your save. Before extracting a new copy, changing sites or clearing browser data, export a JSON file outside the map folder. Imports skip retired IDs and leave locations not listed in the file unchanged.

Enable **Exploration → Street Rumors** and select a map marker to see the details. A dashed gold outline marks an approximate area, not an exact location or floor. Rumors that share an area can be checked off separately.

Under **Settings → Map display**, enable **Show only unverified locations** to see unverified surface and sewer locations separately. Select **Back to main map** or start a route to return. Each view tracks its own progress. A single backup includes both.

## 代码许可

Gucia Library · `Copyright (c) 2026 Hyperlayer`

下表列出的文件中，由本项目权利人提供并有权许可的原创程序代码，采用[木兰宽松许可证第 1 版（MulanPSL-1.0）](LICENSE)。可以按该许可证使用、修改和再分发这些代码，包括商业使用。再分发时请附上许可证并保留原有声明。

| 功能 | 玩家包中的文件 |
| --- | --- |
| 地图页面、界面布局与主题 | `index.html`、`style.css`、`map-theme.css`、`map-theme-bridge.css`、`refined.css` |
| 地图交互、点位详情、侧栏与室内浏览 | `main.js`、`app-utils.js`、`detail.js`、`sidebar.js`、`indoor.js` |
| 收集进度、语言切换、首次使用引导 | `progress.js`、`i18n.js`、`onboarding.js` |
| 路线排序、路线引导和界面动效 | `route-order.js`、`route.js`、`firefly-v4.js`、`map-theme.js`、`refined.js` |

## 数据、素材与第三方组件

- `data.js`、`indoor-data.js`、`surface-routes.js`、`i18n-data.js` 是随地图提供的点位、奖励、室内地图、路线或多语言数据，不列入上述代码许可。路线排序的**实现**与具体路线的**数据**分别处理。
- 游戏底图、角色图、点位截图、视频、游戏名称、标志及其他美术素材不在上述代码授权范围内。文件被程序引用或随包附带，不表示本项目授予其转载或商业使用权。
- Leaflet 和渠道图标使用各自的许可证，而非木兰许可证。详见[第三方声明](THIRD_PARTY_NOTICES.md)。
