# 网络攻防技术期末复习

个人学习用网站。课程讲义、PPT 与教材内容的版权归原课程/原作者所有；请勿公开转发。
网站已设置 noindex 与 robots 禁止索引；站内实验报告副本已隐去姓名和学号。

## 页面
- `index.html`：默认显示当天，也可用顶部「学习日期」下拉、前一天/后一天或「回到今天」切换任意一天（出题老师总结 → 需要看的 PPT → 需要看的实验报告 → 今日验收）；日期保存在 URL 的 `?date=YYYY-MM-DD`，任务进度按日期分开保存。
- `library.html`：完整资料库（只保留 20 天总日程表；83 道实验报告原题、课件与旧版资料等）。总日程表的日期链接会进入对应的每日学习计划。
- `moim.html`：新资料「moim 网络攻防复习提纲」专题（57 页 / 8 章）：老师标注重点表、逐章结构化小抄、原文页码直达；原 PDF 在 `files/moim/moim-network-attack-review.pdf`，阅读地址为 `viewer.html?moim=1&page=N`，也支持高光、笔记本和批注。
- `source-reading.html`：读源码任务 · 逐行语法详解。按日程里的 6 个读源码任务（12/18 lab02、12/20 lab04、12/25 lab07、12/26 lab08、12/31 lab12、1/1 lab13）给出原文代码片段、逐项参数表（含义 + 为什么取这个值）和必背结论，另附 lab05 CSP、lab11 TOCTOU 相关源码。共 39 段源码、37 张语法/参数表；旧「行号速览」收在折叠区。顶部「源码关键行」进入。
- `viewer.html`：PDF 用 PDF.js 读（文字层可选择），实验报告在阅读器内联；同样带今日任务悬浮窗。
- 实验源代码不在本复习网站仓库里：首页顶部和资料库侧栏都有「实验源代码 ↗」入口，指向课程实验代码仓库 `https://github.com/syc13901-cyber/network-attack-and-defense`。「读代码」专项题在资料库的「计算与代码阅读专项」；20 天日程中直接提到具体源码文件的任务（如 12/18 的 `01-S.py`/`02-F.py`、12/25 的 `exploit_L1.py`/`exploit_L2.py`、12/31 的四个 lab12 脚本）也都能点击跳到 GitHub 对应文件。
- 所有页面共享：右上角今日任务悬浮窗（进度保存在本机浏览器）、右下角 DeepSeek 助教悬浮球、左下角笔记本。

## 高光与笔记本（互相独立）
- 在出题老师总结、实验报告、PDF 文字层、DeepSeek 助教回复中选中文字，会出现两个独立按钮：**高光** 与 **加入笔记本**。可以只高光、只记入笔记本，或两个都点。
- 高光存在 `wlgfjs:highlights:v1`，只负责在原文上标记；笔记本存在 `wlgfjs:notebook:v1`，只负责收集摘录。删掉其中一个不会影响另一个。
- 左下角「笔记本」面板分「笔记本」「高光」两个 tab，均可查看来源、回看原文或删除；PDF 高光在翻页/缩放后仍恢复。旧版合并数据首次加载时会迁移进两个列表。
- 笔记本 tab 可点「＋ 新建笔记」自行添加标题和正文（`source: manual`，可再次编辑）；每条自动收录的摘录可点「＋ 加批注」或「编辑批注」，批注保存在该记录的 `annotation` 字段，可保存、修改或清空；都有日期，持久化在本机浏览器。
- 「新建笔记」和「批注」编辑器都可以点「＋ 添加图片」选择图片（单张上限 20 MB），也可以直接 Ctrl+V 粘贴截图；支持只文字、只图片或文字+图片。图片 Blob 存在浏览器 IndexedDB（数据库 `wlgfjs-media`），笔记/批注里保存图片 id 列表；删除记录时同步清理关联图片。
- 需要 Chrome 等支持 CSS Custom Highlight API 的浏览器。

## DeepSeek 助教
首次点击右下角悬浮球时，填入自己的 DeepSeek API Key。Key 仅存放在当前浏览器的 localStorage，并由浏览器直接发送给 `https://api.deepseek.com/chat/completions`，不会写入站点或仓库。可以在对话面板里清除已保存的 Key。
回复按 Markdown 渲染（标题、列表、粗体、引用、表格、代码块；代码块可复制），HTML 先经 DOMPurify 消毒；回复中的文字可选中，分别高光或加入笔记本。
和助教的聊天记录按学习日期保存在本机浏览器 localStorage（`wlgfjs:deepseek-chatlog:v1`），刷新/再次打开同一日期会恢复，并作为后续提问的上下文；清空当前日期对话会同时移除该日期的聊天高光，但不影响笔记本摘录。

## 浏览器端第三方库
- `assets/vendor/marked.umd.js` (marked 18.4.2) + `assets/vendor/purify.min.js` (DOMPurify 3.5.1)：仅用于渲染/消毒 DeepSeek 的 Markdown 回复。
- `assets/vendor/pdfjs/` (PDF.js 6.5.438)：PDF 页面、文字层和可选辅助文件（cmaps / standard_fonts / wasm / iccs）。
- 对应 LICENSE 文件也在 `assets/vendor/` 下。

## 更新站点
- 源文件在工作区的 `90+备考/`、`期末复习/`、`课程PPT/`；构建与 QA 脚本已归档在 [`network-attack-and-defense/study-site-build`](https://github.com/syc13901-cyber/network-attack-and-defense/tree/main/study-site-build)。
- 修改后重新生成 `library.html`、`data/schedule.js`、`reports/`、`index.html`、`viewer.html`、`moim.html`、`source-reading.html`，运行 `verify_*` / `qa_*` 回归，再 commit + push 即可。运行脚本前需按该目录 README 调整原工作区路径并安装依赖。
