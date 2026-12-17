# 网络攻防技术期末复习

个人学习用网站。课程讲义、PPT 与教材内容的版权归原课程/原作者所有；请勿公开转发。
网站已设置 noindex 与 robots 禁止索引；站内实验报告副本已隐去姓名和学号。

## 页面
- `index.html`：默认显示当天，也可用顶部「学习日期」下拉、前一天/后一天或「回到今天」切换任意一天（出题老师总结 → 需要看的 PPT → 需要看的实验报告 → 今日验收）；日期保存在 URL 的 `?date=YYYY-MM-DD`，任务进度按日期分开保存。
- `library.html`：完整资料库（只保留 20 天总日程表；83 道实验报告原题、课件与旧版资料等）。总日程表的日期链接会进入对应的每日学习计划。
- `viewer.html`：PDF / 实验报告阅读器；同样带今日任务悬浮窗。
- 所有页面共享：右上角今日任务悬浮窗（进度保存在本机浏览器）、右下角 DeepSeek 助教悬浮球。

## DeepSeek 助教
首次点击右下角悬浮球时，填入自己的 DeepSeek API Key。Key 仅存放在当前浏览器的 localStorage，并由浏览器直接发送给 `https://api.deepseek.com/chat/completions`，不会写入站点或仓库。可以在对话面板里清除已保存的 Key。

## 更新站点
- 源文件与构建脚本在工作区的 `90+备考/`、`_build/build_study_site.py`、`_build/build_daily_site.py`。
- 修改后重新生成 `library.html`、`data/schedule.js`、`reports/`、`index.html`、`viewer.html`，再 commit + push 即可。
