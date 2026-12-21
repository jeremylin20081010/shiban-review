<p align="center">
  <img src="extension/icon128.png" width="72" height="72" alt="拾版图标">
</p>

<h1 align="center">拾版 · 秀米图文工作台</h1>

<p align="center">把 Word 文稿和照片自动排成公众号图文，对照原文校对，用同一条链接送审和更新。</p>

<p align="center">
  <a href="https://github.com/jeremylin20081010/shiban-review/releases/latest"><strong>下载最新正式版</strong></a> ·
  <a href="https://github.com/jeremylin20081010/shiban-review/archive/refs/heads/main.zip">下载 v1.15.0 源码包（main）</a> ·
  <a href="https://shiban-review.onrender.com/studio/">网页版创作台</a> ·
  <a href="https://shiban-review.onrender.com/admin/">审稿管理台</a>
</p>

<p align="center">
  <a href="#安装-chrome-插件">安装插件</a> ·
  <a href="#发给老师审阅">送审与定稿</a> ·
  <a href="#升级与发布">升级与同步</a> ·
  <a href="STUDIO.md">网页版指南</a> ·
  <a href="CHANGELOG.md">更新日志</a> ·
  <a href="LICENSE">CC0 1.0</a>
</p>

## 选一个入口

| 我想做什么 | 从哪里开始 |
| --- | --- |
| 批量读取公众号文章、抓取秀米模板、导入 Word 和配图、校对、送审 | 安装完整 Chrome 插件，加载源码包中的 `extension/` |
| 粘贴文章、导入导出 JSON、用自己的 API 设计模板 | 直接打开[网页版创作台](https://shiban-review.onrender.com/studio/) |
| 给文章批注、改文或确认通过 | 在微信或浏览器打开作者发来的完整链接，无需安装插件或登录 |
| 管理稿件、给同事授权、锁定定稿 | 用 GitHub 登录[审稿管理台](https://shiban-review.onrender.com/admin/)，需有相应权限 |

### v1.15.0 · 公众号参考库

完整 Chrome 插件新增公众号参考库。按日期批量读取文章，比较文案与排版，再选择套用模板、导入全文或导出合集。[查看更新日志](CHANGELOG.md)

[下载 v1.15.0 源码包（main）](https://github.com/jeremylin20081010/shiban-review/archive/refs/heads/main.zip)，完整解压后加载 `extension/`。已发布的 [v1.14.0](https://github.com/jeremylin20081010/shiban-review/releases/tag/v1.14.0) 包含自动复检和四档手机预览，尚无公众号参考库。

**按账号找历史文章**　打开「公众号参考库」后，默认显示第三方极媒的历史查询。无需登录或操作个人微信。仅在你填入自己的极媒密钥并确认费用后发起查询。模型密钥不能用于这项服务。

1. 在「搜公众号」输入关键词，例如「北京大学」。[微信搜一搜账号结果](https://www.xmedi.cn/docs/p/wechat.search.accounts)由极媒提供，按认证主体和原始 ID 勾选一个或多个账号。首次成功查询后，密钥在本机加密保存。
2. 选择北京时间的起止日期，设置每轮的历史页数和正文篇数上限，再点「批量读取」。拾版用账号 ID 翻阅[历史发文](https://www.xmedi.cn/docs/p/wechat.accounts.posts)，按日期筛选，逐篇获取[原文 HTML](https://www.xmedi.cn/docs/p/wechat.articles.html)。标题或正文不必出现搜索词。
3. 极媒会收到关键词、账号 ID 和对应的文章链接。按文档价，搜索每页 ¥0.15，历史每页 ¥0.12，正文每篇 ¥0.15。成功的空列表也可能计费。默认一轮最多 5 页历史和 10 篇正文，估算 ¥2.10，搜号另计，实际以服务商为准。达到上限后可在当前工作台继续，继续前会重新确认费用。
4. 在「覆盖范围与失败原因」核对每个账号已查页数、最早与最晚日期、是否到达列表末页及失败记录。翻到末页仅表示服务返回的列表已查完。删除、受限、未收录的文章可能缺失。
5. 切换「查看原文排版」和「查看可编辑版」。点「只用模板」参考版式，或「导入全文」并确认导入。关闭工作台前下载单篇 JSON、合集 JSON 或分篇 ZIP。合集中每篇文章也可单独导入。

**免费读取**　只粘贴公开微信文章链接，或取消勾选历史查询，使用搜狗微信搜文章。免费搜索只处理已加载结果中勾选的署名和链接，无法按账号翻历史。免费模式通过临时 Chrome 标签访问公开网页，遇到验证会暂停。

**JSON 里保存什么**　`original.html` 保存服务返回的正文片段或公开网页的正文 DOM，`original.images` 将图床地址对应到原始图片数据或缺失原因。允许读取微信图床后，拾版会尝试内嵌正文图与背景图。外站图、受限图和过大的图片可能只有地址。`blocks` 保存可编辑图文，`layout.paragraphs` 保存段落样式，`layout.capture` 保存成功提取的模板组件和装饰。原文存档和后续编辑各自保留，导出时注意原稿也在文件中。静态预览不执行脚本，不能保证复现微信交互、外部样式和所有 SVG 效果。参考库不调用模型，也不向审稿服务上传采集内容。请只处理有权使用的文章和模板。

### 改稿后怎么复检

1. 在完整插件点「手机」，可选 320、360、390、430 px。预览空间不足时，「自动复检」右侧显示实际宽度。
2. 编辑、撤销或换模板后，展开「自动复检」查看标点、样式、图组和宽度提示，点带编号的提示打开对应内容。
3. 若要持续核对文案，先在「校对文章」中用当前成稿和原文完成一次比对。后续在同一个工作台修改本稿时会继续对照。切换稿件后请重新选择原文。复检只在本机运行。

## 安装 Chrome 插件

1. 使用 Chrome 120 或更高版本。可下载上方的 v1.15.0 源码包，或在[最新正式版](https://github.com/jeremylin20081010/shiban-review/releases/latest)的 **Assets** 下下载 **Source code (zip)**。右键选择「全部解压缩」，把解压后的文件夹放在准备长期保留的位置。
2. 在地址栏打开 `chrome://extensions/`，开启「开发者模式」，点「加载已解压的扩展程序」。
3. 选择 **`extension/`** 文件夹。这一层能同时看到 `manifest.json`、`index.html` 和 `manual.html`。
4. 在 Chrome 工具栏点拾版图标。打开「校对文章」可查看版本号，点「使用帮助 → 打开完整使用手册」可按任务查阅。

> `extension/` 是完整插件，`studio/` 是独立创作台，`sync/` 是可选的 Windows 同步工具。日常排版、校对和导出可在本机完成，无需 API Key。

## 排好一篇推文

1. **选模板。** 在 Chrome 中打开有权使用的秀米图文或公众号文章。点「抓取模板 → 自动提取全篇」，检查预览后点「保存并自动套用」。
2. **导入文稿。** 把一份 `.docx`、`.txt` 或 `.md` 和配图一起拖入工作台，也可以点「粘贴文案与配图」。拾版按新稿增减小节，并区分标题、正文、图注、注释和署名。
3. **核对照片。** 切到「手机」预览。两张照片共用一句说明时，在原稿中连续放两张照片，把图注写在第二张下方。点图注可以核对或调整对应张数。
4. **对照原文。** 点「校对文章 → 用当前成稿」，再导入审定原文，逐项核对文案、标点和排版。成稿已在秀米时，可选「抓取整篇文章」。
5. **交付。** 需要审核时先[发给老师审阅](#发给老师审阅)。确认最终内容后，在秀米正文中放好光标，回工作台点「写入秀米」，在秀米预览并保存。

「读取推文与 JSON」提取正文和配图顺序。「抓取模板」复用原稿的组件和装饰。两者都直接读取网页结构。若选入素材栏，打开图文预览页再试，或用「框选范围」圈定正文。动态交互、视频和受限图片可能无法完整还原。

## 发给老师审阅

### 首次送审

1. 打开「送审 → 设置审稿服务」。本站根地址为 `https://shiban-review.onrender.com`。使用自建服务时，填写对应站点的根地址。
2. 在「管理口令」栏粘贴自己的[个人口令或站点所有者口令](#管理员与稿件权限)，点「测试并记住」。测试只验证连接。点「生成审稿链接」才会上传本稿图文。
3. 点「复制链接」，把包含 `#` 后全部内容的链接发给老师。持链接者可查看稿件和历次意见，请只发给审核人。
4. **生成链接后再导出一次 `.shiban` 工程。** 下次打开这份工程，就能继续管理同一篇审稿。

### 老师改稿，作者更新

老师在手机上点段落或照片即可批注。改文字时点「载入原文修改 → 保存改文」。同一标签页刷新后可点「继续草稿」找回未提交的输入，最长保留 24 小时。关闭标签页前请提交需要保留的意见。

作者打开原工程，点「送审 → 刷新意见」，逐条核对并按需点「采纳到本稿」。确认本机成稿后点「更新原链接」，老师刷新原链接即可查看新版。

需要离线审阅时，展开「链接管理与离线审阅」，导出 HTML 给老师。老师在关闭页面前下载反馈 JSON，作者在原工程中导入。

### 比较、恢复与定稿

| 操作 | 结果 |
| --- | --- |
| 在「送审 → 历史版本与修改对比」选两版，点「对比文字」 | 红色标出原文，绿色标出改后内容。配图变化提示可辅助核对张数和顺序 |
| 左侧选旧版，核对版号后恢复 | 例如在第 4 版恢复第 2 版，原链接会显示第 5 版，状态为「待复审」 |
| 老师点「审核通过」，站点所有者在管理台点「锁定定稿」 | 原链接仍能阅读。改文、批注和更新版本需先由所有者点「解锁改稿」 |

每篇保留**当前版和最近 5 个历史版**。旧版恢复只作用于在线审稿副本。下次更新原链接前，请核对本机工程，避免覆盖已经恢复的内容。长期留存请另存工程。

## 管理员与稿件权限

- **站点所有者** 在[管理台](https://shiban-review.onrender.com/admin/)查找同事的 GitHub 用户名，核对数字 ID，选择「仅自己的」或「全部稿件」，再点「确认授权」。权限可以随时修改或撤回。
- **受邀管理员** 登录后，在「个人插件口令」点「生成并复制」。每次生成都会停用旧个人口令。请在使用该账号的插件中同步更新。
- 选择「仅自己的」时，管理员可以处理自己用个人口令创建的稿件。选择「全部稿件」时，还可以处理其他人创建的稿件和旧版稿件。更新不改变归属。授权、查看总口令及锁定和解锁定稿均由站点所有者操作。

<details>
<summary>查看总口令、撤权和停用误发的链接</summary>

站点所有者点「用 GitHub 再次确认」，返回后 60 秒内点「显示 20 秒」。复制、切换窗口或超时后口令会隐藏。总口令可管理全部稿件，请给同事分配个人口令。

撤权会停用对应账号的管理会话和个人口令。老师收到的链接仍然有效。如需收回链接，在管理台点「停用并换新」，再把新链接发给审核人。若曾共享总口令，请在托管后台轮换并更新自己的插件。

</details>

## 保存与交换文件

工作台自动保存当前入口的最后一稿，还会在本机暂存最近一段未完成的编辑。切换稿件前，请单独导出需要留存的版本。

| 文件 | 用途 | 如何打开 |
| --- | --- | --- |
| 可编辑工程 `.shiban` | 保留图文、版式和原审稿关联 | 「打开工程」 |
| 文章 JSON | 在工作台和网页版之间交换文章，导入后成为独立新稿 | 「读取推文与 JSON」或直接拖入 |
| 模板 JSON | 在其他稿件中复用 AI 设计参数 | 「AI 设计模板 → 导入模板 JSON」 |
| 审稿反馈 JSON | 接收老师的离线审阅意见 | 原工程中的「送审 → 导入反馈文件」 |

网页版导出的文章可能保留外链图片。需要长期存档时，先导入完整插件，确认图片已内嵌，再导出工程。

## 用自己的 API 设计模板

在「AI 设计模板 → API 设置」填写兼容 Chat Completions 的地址、模型 ID 和 API Key。设计要求可以这样写。

> 校园科研活动简报，深蓝色编号标题，正文 16px、首行缩进两字，正文不加框。两张照片并排，图注居中用浅灰色小字，注释比正文小两号。

点「生成预览」，核对模型和服务地址后确认。满意后点「保存并套用到全文」。

- 模板设计向模型发送设计要求和样式规则。另行启动「API 辅助识别」会发送稿件文字、段落序号和图片位置。模型服务商可能计费。
- 插件和网页版分别在本机加密保存 API Key。工程、文章和模板导出均不包含设置中的密钥。旧版用户请在原浏览器打开网页版，确认显示「已加密保存」。[查看迁移说明](STUDIO.md)

## 升级与发布

升级前先导出重要的 `.shiban` 工程，关闭工作台，沿用原插件目录和 Chrome 用户配置。卸载扩展或清除浏览器数据可能导致本机设置丢失。

**手动升级**　完整解压所选版本的 ZIP，用新版 `extension/` 里的文件和子目录覆盖原插件目录。升级到 v1.15.0 时，确认包含 `wechat-library.js`、`wechat-browser.js` 和 `wechat-panel.js`。到 `chrome://extensions/` 点拾版的「重新加载」，打开「校对文章」核对版本号。

**Windows 自动同步（可选）**　启用后，当前用户的计划任务每 30 分钟检查一次 `main` 分支，可能早于正式版收到新代码。工具只同步完整插件代码，稿件和老师的意见仍由作者核对、采纳。

1. [下载 main 源码包](https://github.com/jeremylin20081010/shiban-review/archive/refs/heads/main.zip)，完整解压到单独的目录，打开 `sync/`。
2. 双击 `Sync.cmd`，输入 `1`，选择 **Chrome 当前加载的插件目录**里的 `manifest.json`。核实路径后输入 `YES`。
3. 首次启用后在 Chrome 扩展管理页重新加载拾版。以后打开同步菜单，选 `2` 立即同步，`3` 停止，`4` 恢复，`5` 暂停并回退上一次代码更新。[同步工具说明](sync/README.md)

<details>
<summary>Windows 提示找不到脚本或脚本未签名</summary>

- **找不到 ShibanSync.ps1**　对下载的 ZIP 选择「全部解压缩」。在解压后的 `sync/` 中确认 `Sync.cmd` 和 `ShibanSync.ps1` 放在一起。若只看到 `ShibanSync`，在资源管理器中开启「查看 → 显示 → 文件扩展名」。
- **脚本未签名**　核对文件来源和脚本内容后，若设备策略允许，右键 `ShibanSync.ps1`，打开「属性 → 常规」，勾选「解除锁定」并应用，再运行 `Sync.cmd`。受组织策略限制时可使用手动升级。[微软说明](https://learn.microsoft.com/zh-cn/powershell/module/microsoft.powershell.core/about/about_signing?view=powershell-5.1)

</details>

## 自行部署 GitHub 登录

<details>
<summary>自建审稿服务、配置 OAuth 和升级数据库</summary>

1. 使用 Node.js 24 和 PostgreSQL。本站由 Render 从 `main` 部署，使用 Neon PostgreSQL。自建可参考 [render.yaml](render.yaml)。设置 `REVIEW_POSTGRES=1`、`DATABASE_URL` 和独立的 `REVIEW_ADMIN`。管理口令使用 24 至 256 个不含空格的可打印 ASCII 字符。
2. 在托管平台设置 `SHIBAN_OWNER_ID` 为站点所有者的 GitHub 数字 ID。管理台需要 HTTPS 和 PostgreSQL。
3. 在 GitHub [注册专用 OAuth App](https://github.com/settings/applications/new)。主页填站点 HTTPS 根地址，Redirect URI 填根地址加 `/admin/callback`，关闭通配符和 Device Flow。
4. 将 Client ID 和 Client Secret 分别保存到托管平台的 `GITHUB_CLIENT_ID` 和 `GITHUB_CLIENT_SECRET`，重新部署后打开 `/admin/`。请把密钥留在托管平台，避免写入仓库。
5. 升级时一并部署 [versions.cjs](versions.cjs) 和新版管理台，保留原数据库连接和站点口令。服务会自动创建历史版本表，数据库账号需要建表权限。历史图文会占用额外存储空间。

本地文件模式可运行 `node server.cjs`，默认管理口令保存在用户目录下的 `.shiban-review/owner.key`。

</details>

<details>
<summary>维护者发布新版</summary>

1. 同步[完整插件](extension/manifest.json)、[独立创作台扩展](studio/manifest.json)和[服务端](package.json)的版本号，更新工作台、手册、[更新日志](CHANGELOG.md)和本页 ZIP 链接。
2. 在仓库根目录使用 Node.js 24 运行 `node --test`，在 Chrome 复核导入、排版、送审与工程重开。确认发布内容不含密钥、口令或真实稿件。
3. 打开[新建 Release](https://github.com/jeremylin20081010/shiban-review/releases/new)，创建与版本号一致的标签，目标选 `main`。填写版本说明，核对后点 **Publish release**。正式版请勾选 **Set as latest release**。[GitHub 发布指南](https://docs.github.com/zh/repositories/releasing-projects-on-github/managing-releases-in-a-repository)

</details>

## 许可

拾版的原创代码、文档和资源采用 [CC0 1.0 通用](LICENSE)（`CC0-1.0`）。在法律允许的范围内，权利人放弃相关著作权及邻接权。详见 [Creative Commons 中文说明](https://creativecommons.org/publicdomain/zero/1.0/deed.zh-hans)。

第三方组件及其素材仍适用各自的许可，包括 [JSZip](extension/lib/JSZip-LICENSE.txt) 和 [Lucide](extension/lib/Lucide-LICENSE.txt)。用户导入的文章、照片、模板和审稿内容不在本项目的 CC0 声明范围内。
