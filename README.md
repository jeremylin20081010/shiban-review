<p align="center">
  <img src="extension/icon128.png" width="72" height="72" alt="拾版图标">
</p>

<h1 align="center">拾版 · 秀米图文工作台</h1>

<p align="center">把文稿和照片排成公众号图文，核对原文，再用同一条链接送审和更新。</p>

<p align="center">
  <a href="https://github.com/jeremylin20081010/shiban-review/archive/refs/tags/v1.11.0.zip"><strong>下载 v1.11.0 源码包</strong></a> ·
  <a href="https://github.com/jeremylin20081010/shiban-review/releases">版本记录</a> ·
  <a href="https://shiban-review.onrender.com/studio/">网页版创作台</a> ·
  <a href="STUDIO.md">网页版指南</a> ·
  <a href="LICENSE">CC0 1.0</a>
</p>

**第一次使用**请从下方安装 Chrome 插件。排版、校对和导出都可在本机完成，无需 API Key。只想试用文章 JSON 和模板设计，可以直接打开网页版。

## 安装 Chrome 插件

1. 使用 Chrome 120 或更高版本。下载上方 ZIP，完整解压，把文件夹放在准备长期使用的位置。
2. 在地址栏打开 `chrome://extensions/`，开启右上角的「开发者模式」，点击「加载已解压的扩展程序」。
3. 选中解压后的 **`extension/`** 文件夹。打开这一层就能看到 `manifest.json`。点击 Chrome 工具栏中的拾版图标，打开工作台。[Chrome 安装示例](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world)

> 仓库中还有一个 `studio/` 目录，对应独立创作台。需要抓取秀米模板、校对和送审时，请加载 `extension/`。安装后点「使用帮助 → 打开完整使用手册」可查看详细步骤。

## 排好一篇推文

| 要做的事 | 在工作台里的操作 |
| --- | --- |
| 导入文稿和照片 | 将一份 `.docx`、`.txt` 或 `.md` 与配图一起拖入，或点「粘贴文案与配图」。拾版会识别标题、正文、图注、注释和署名。 |
| 复用已有版式 | 在 Chrome 打开有权使用的秀米图文或公众号文章，点「抓取模板 → 自动提取全篇」。看过当前稿预览后，点「保存并自动套用」。 |
| 整理配图 | 切到「手机」预览。多张照片共用一句说明时，把照片连续放置，图注写在最后一张下方。点图注可核对或调整对应张数。 |
| 对照原文 | 点「校对文章 → 用当前成稿」，再粘贴或导入审定原文。已写入秀米时，可改用「抓取整篇文章」。按文案、标点和排版逐项核对。 |
| 写入秀米 | 在秀米正文中放好光标，回到工作台点「写入秀米」。在秀米预览中检查图片和样式，再手动保存。 |

**读取文章与抓取模板是两个入口。**「读取推文与 JSON」用于保留正文和配图顺序，「抓取模板」用于把原稿的组件和装饰套到新稿。两者都直接读取网页结构，无需截图。若编辑页混入素材栏，优先打开图文预览页。动态交互、视频和受限图片可能无法完整还原。

## 发给老师审阅

1. **首次连接**　点「送审 → 设置审稿服务」，服务地址填 `https://shiban-review.onrender.com`，输入自己的管理口令，点「测试并记住」。也可以先在手机微信中打开[访问测试页](https://shiban-review.onrender.com/)。
2. **生成链接**　点「生成审稿链接 → 复制链接」，把包含 `#` 后内容的完整链接发给老师。老师可以在手机上点段落或图片批注、直接改文、提交全文意见或审核通过。
3. **留存工程**　首次生成链接后，点「导出 → 可编辑工程」，保存 `.shiban` 文件。以后重新打开这份工程即可找回对应审稿。
4. **更新同一条链接**　点「送审 → 刷新意见」，核对老师的改文，按需「采纳到本稿」。修改完成后点「更新原链接」，老师刷新页面即可查看新版。

> 审稿链接包含访问凭据，只发给审核人。误发时可点「停用旧链接并换新」。管理口令只供作者使用。需要离线审阅时，在「链接管理与离线审阅」中导出审稿网页，老师审完下载反馈文件发回即可。

## 保存与交换文件

工作台会在本机保留当前入口的最后一稿。切换稿件前，请把需要长期保存的版本单独导出。

| 文件 | 适合什么场景 | 重新打开 |
| --- | --- | --- |
| 可编辑工程 `.shiban` | 继续编辑、保留稿件版式和原审稿关联 | 「打开工程」 |
| 文章 JSON | 交换标题、段落、图片和排版参数，导入后成为独立新稿 | 「读取推文与 JSON」或直接拖入 |
| 模板 JSON | 在其他稿件中复用 AI 设计参数，无需再次请求模型 | 「AI 设计模板 → 导入模板 JSON」 |
| 审稿反馈 JSON | 接收离线审阅意见 | 在原工程点「送审 → 导入反馈文件」 |

网页直接下载的文章 JSON 可能保留外链图片。需要长期存档时，先导入工作台，确认图片已成功内嵌，再导出文章或工程。

## 用自己的 API 设计模板

点「AI 设计模板 → API 设置」，填写兼容 Chat Completions 的接口地址、模型 ID 和自己的 API Key，保存后可以这样描述版式。

> 校园科研活动简报，深蓝色编号标题，正文 16px、首行缩进两字，不加正文框。两张照片并排，图注居中用浅灰色小字，注释比正文小两号。

点「生成预览」，确认模型和服务地址，满意后点「保存并套用到全文」。已保存的模板可重复使用。

- **AI 设计模板**向所选模型发送设计要求和样式规则，不附带当前稿件。
- **API 辅助识别**需要单独触发，会发送稿件文字、段落序号和图片位置。模型服务商可能计费。
- 插件按接口地址在本机加密保存密钥。文章、模板及工程导出不包含设置里的密钥。网页版与插件的数据各自保存。

## 升级与发布

**升级已安装的插件**　先备份 `.shiban` 工程并关闭旧工作台。从 [Releases](https://github.com/jeremylin20081010/shiban-review/releases/latest) 下载新版，解压后将 `extension/` **里面的内容**复制到原插件目录。在 `chrome://extensions/` 点拾版的重新加载按钮，再打开工作台。请沿用原目录和 Chrome 用户配置，避免卸载扩展或清除本地数据。

<details>
<summary>维护者 · 发布新版、运行测试与部署</summary>

1. 更新 [插件版本号](extension/manifest.json)、工作台和使用手册中的版本说明，同步本页下载链接。提交前检查文件中没有密钥、数据库连接串、管理口令或真实稿件。
2. 在仓库根目录使用 Node.js 24 运行 `node --test test/extension.test.cjs test/studio.test.cjs`。在 Chrome 中复核导入、排版、送审与工程重开。
3. 确认目标提交已进入 `main`，打开[新建 Release](https://github.com/jeremylin20081010/shiban-review/releases/new)。创建与插件版本匹配的标签，如 `v1.12.0`，选择目标分支，填写标题、变更和升级说明，核对后点击 **Publish release**。[GitHub 发布指南](https://docs.github.com/zh/repositories/releasing-projects-on-github/managing-releases-in-a-repository)
4. [GitHub 会提供该标签的源码包](https://docs.github.com/zh/repositories/releasing-projects-on-github/about-releases)。若另附插件专用 ZIP，请只打包 `extension/` 中的文件，确保解压后可直接看到 `manifest.json`。发布 Release 后，已解压的插件仍需手动更新。

审稿服务由 [server.cjs](server.cjs) 提供，部署配置见 [render.yaml](render.yaml)。当前站点通过 Render 从 `main` 部署，审稿数据存入 Neon PostgreSQL。部署时在托管平台设置 `REVIEW_POSTGRES`、`DATABASE_URL` 和 `REVIEW_ADMIN`。只使用本地排版与校对时无需部署服务。

</details>

## 许可

拾版的原创代码、文档和资源采用 [CC0 1.0 通用](LICENSE)（`CC0-1.0`）。在法律允许的范围内，权利人放弃相关著作权及邻接权。详见 [Creative Commons 中文说明](https://creativecommons.org/publicdomain/zero/1.0/deed.zh-hans)。

第三方组件及其素材仍适用各自的许可，包括 [JSZip](extension/lib/JSZip-LICENSE.txt) 和 [Lucide](extension/lib/Lucide-LICENSE.txt)。用户导入的文章、照片、模板和审稿内容不在本项目的 CC0 声明范围内。
