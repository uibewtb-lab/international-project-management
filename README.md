# V138.14.0-beta.5 试用版

- 项目录入首项更名为「项目备案」。
- 审批与条件核验记录增加对外合同，列出签约时间、金额、币种和已登记的折合美元金额、生效时间。
- 收汇计划变更原因可留空，保留修改记录和到账分配校验。
- 概算、预算可多次调整。每次调整独立填报，按年月排列，同月按录入顺序排列。补录更早的调整不会覆盖较晚记录。原审批数据保留。

Excel 沿用现有模板。多次调整在年月、金额、币种、毛利率四列内按行对应，每次占一行。试用前请导出 JSON 备份。正式版仍为 V138.13.4。

# V138.14.0-beta.4 试用版

项目录入新增「转平台项目」。旧 OA 资料缺失时，填写项目名称并选择最远已达节点即可建档。地区部、国别、项目级别和已达节点资料均可后补。填写的日期和金额仍须符合业务规则，后续推进与计划矩阵沿用现有流程。

本次只增加手工录入入口。请用 JSON 备份保留转平台标识，Excel 模板未增加此类别。正式版仍为 V138.13.4。

# V138.14.0-beta.3 试用版

概算与预算统一按金额、币种同排，非美元时折合美元金额独占下一行，毛利率再单列一行。推进和编辑概算时，潜在合作伙伴和成本分析报告移到金额之前并独占一行。保留上一版分批填报优化。

仅供试用，正式版仍为 V138.13.4。试用前请导出 JSON 备份。

# V138.14.0-beta.2 试用版

里程碑计划与实际交付进度中的培训、工厂验收、发货、临时验收／功能验收、最终验收统一按批次分卡。每批单独编号，移除操作跟随本批，新增按钮位于列表末尾。新增后自动聚焦新批次，方便连续填报。

本次沿用原有计划与实际关联、矩阵同步及金额校验规则。正式版仍为 V138.13.4。试用前请导出 JSON 备份。

# V138.14.0-beta.1 试用版

统一项目录入、备注风险告警、金额标签及折算框显示。仅供试用，正式版仍为 V138.13.4。

# 国际项目动态管理 · V138.13.4 主版

## 仅凭仓库接手

先读 [AGENTS.md](AGENTS.md) 和 [当前状态](docs/STATUS.md)，再执行 `node tools/check-agent.mjs`。面向能访问此仓库的开发者和 AI。无需另外下载文档、真实数据或旧版 HTML。运行测试需要安装下面列出的依赖。

[业务需求](docs/REQUIREMENTS.md) · [规则矩阵](docs/BUSINESS_RULES.md) · [架构索引](docs/ARCHITECTURE.md) · [数据字典](docs/DATA_DICTIONARY.md) · [视觉规范](docs/UI_GUIDELINES.md) · [业务决策](docs/DECISIONS.md) · [验收](docs/TESTING.md) · [已知问题](docs/KNOWN_ISSUES.md) · [版本记录](CHANGELOG.md)


合并 V138.11.7 填报优化与 V138.10 分包统计。原主版为 V138.9，见 docs/v138.9.sha256，前两版清单见 docs/v138.1.sha256 和 docs/v138.sha256。交付版清单见 docs/candidate.sha256。代码直接放在 dist，目录名沿用原网站约定。请修改模块源码，避免手改生成的单文件 HTML。业务数据不随源码交付。

## 干净目录验证

实测 Node.js 24.24、Python 3.12.16 配合 lxml 6.1.1。进入源码目录，在虚拟环境中执行以下命令。内网请使用 IT 批准的软件源或预先准备的安装包。Windows 可用 python 替换 python3。

```sh
python3 -m pip install -r requirements.txt
python3 tools/check.py
python3 -m http.server 8080 --bind 127.0.0.1 --directory dist
```

打开 http://127.0.0.1:8080/。测试失败时看首个断言，按 tests/link.mjs、rules.test.mjs、matrix.mjs、regression.mjs 分组排查。最后一组依赖先运行 python3 tools/build.py。build/ 内生成两套离线包。打包器从 app.mjs 自动解析依赖顺序并检查循环和孤立模块。使用同目录具名导入、具名导出（函数、常量、导出列表），不要使用别名、默认导出或动态导入。测试会检查两次打包哈希和两套模板内容。

## 真实浏览器回归

先完成上面的 tools/check.py。浏览器验收的测试依赖独立于运行环境，部署 dist 时不用安装 Node、Python 或浏览器驱动。在有 Node.js 24 和 Python 的测试机上执行下列命令。Chromium 选择 IT 批准的本地程序，设置 CHROME 为其绝对路径。若系统只有 python 命令，请把 PYTHON 指向实际解释器。预留本机端口 18882。测试使用新浏览器上下文和合成记录。

```sh
npm ci --ignore-scripts
CHROME=/path/to/chromium npm test
```

Windows PowerShell 示例

```powershell
npm ci --ignore-scripts
$env:CHROME = "C:\Program Files\Google\Chrome\Application\chrome.exe"
$env:PYTHON = "python"
npm test
```

查看 build/screens 下的截图。两套路径均须显示 PASS 48 和 advanced 30、failures 0。若发生失败，先看测试输出中最后一个成功节点和 failure.png，再查 docs/audit.md。版本校验值以 docs/candidate.sha256 为准，在支持 sha256sum 的环境使用 sha256sum -c docs/candidate.sha256。

## 部署与回退

内网试用将 dist 内容按同一版本整体部署到 HTTPS 站点，配置 .mjs 为 JavaScript MIME，保留相对路径和模板文件。禁止用本地调试服务器做生产服务。浏览器开发者工具先看模块响应、控制台、模板下载，再追入口和校验函数。报障保留版本、入口、级别、最远节点、操作和脱敏错误，不提交真实台账。

本版沿用主版存储 intl-project-desk-v1。两个试用分支各自独立，若多份台账均有新增记录，请分别备份并核对差异，恢复时先核对新增与更新预览；匹配项目按字段合并，不能用旧备份直接回滚整库。更换域名、协议、端口、浏览器或离线路径可能读不到原记录。上线前停止录入，导出 JSON，保留原站点、原包和原始备份。在隔离浏览器中试恢复，对账项目数、各币种金额、分包、收汇分配和完成年月。失败时切回旧目录并恢复原备份，先另存升级后的新增数据，避免直接覆盖。不要把 Excel 当成全量备份。

多人共享前由 IT 配置统一身份、部门及项目权限、服务端校验、事务、版本冲突检测、审计日志及备份恢复。当前无共享后端，多个标签页同时编辑可能覆盖。正式上线需另行做权限、并发、恢复和浏览器验收。

## 正式发布

[下载最新正式版](https://github.com/uibewtb-lab/international-project-management/releases/latest)。请在 Assets 中选择对应系统的 Offline.zip。完整解压后打开 Open-Offline.html。

维护者在分支上更新 package.json 和 package-lock.json 的版本、dist/index.html 显示版本、状态文档和变更记录，并新增 docs/releases/v版本号.md。合入 main 后 Project regression 通过才会发布新版本。使用三段数字版本号，按递增顺序提交。每版包含两个离线包、Excel 模板、源码 ZIP 和 Release-Notes.md。GitHub 还会自动附带两个源码归档。

已发布标签不会覆盖。可在 Actions 中选择 Project regression，在 main 上手动重跑。若上传中断留下草稿，请先检查草稿、附件和目标提交，确认无误再发布。不得上传真实台账。
