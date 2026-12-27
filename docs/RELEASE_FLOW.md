# 并行回归与发布操作

适用于此流程启用后的新候选提交。既有标签、附件和验收记录保持原样。每次交付仍须遵循[四级标准](RELEASE_ACCEPTANCE.md)。以下步骤不自动合并、不替代发布授权。

## 开发及全量验证

1. 从最新 main 建独立分支。更新版本、测试、适用规则和说明。试用版和正式版各有独立版本号及发布说明。
2. 先本地复现并跑受影响的专项、node tools/check-agent.mjs 和 python3 tools/check.py。推送候选提交。GitHub Actions 的 Project regression 提供完整回归，无需在本地重复执行整套。离线排查仍能用 npm test 完整串行执行。用户明确指定本地全量时仍须执行。
3. 检查 test 汇总任务。full 按 package.json 的 npm test 命令图执行。规则及专项、基础浏览器、界面、手工、Excel、JSON、转平台和 V138.9 迁移分 8 组。所有组必须成功，构建摘要必须一致。新增脚本必须接入 npm test，同时扩充 tools/evidence.py 的预期清单、正反例、统计和交叉证据。更新业务规则时同样重新全量。
4. 失败、缺项或统计不符须定位修复并重跑。PR 和手动触发强制完整回归。正式候选证据采用同仓库 push 成功运行，不能用 PR 模拟合并提交或失败运行替代。测试产物在 Actions 的 acceptance-运行尝试序号中，原始分组日志 part-* 保留 7 天。

## 哪些结果可复用

- archive。相同版本仅增加验收记录和 docs/candidate.sha256，或相同提交在另一分支已完整通过。比较 Git 跟踪文件的路径、模式和内容指纹。规则、模板、依赖、构建、脚本和工作流必须一致。重新生成的两个离线包摘要也须相同。
- promotion。仅适用于已发布且已归档的同版本 beta.N 转正式版。以已发布预发布标签为祖先，保持原有测试、代码、业务规则、模板、工具链、锁定依赖不变。仅允许版本字段、侧栏版本标识、README、STATUS、CHANGELOG、发布说明和验收档案变化。以试用版为基础快进或合并，保留其验收 JSON。版本变动后重新构建、重新计算包摘要及生成正式版独立报告。
- 两种方式都只取原始 full 运行的成功证据。核对仓库、工作流路径、提交、运行、验收产物与完整性。每次重跑构建检查、规则、入口、网页和离线、金额及 Excel 关键用例。报告同时列出全量和本次运行，复用的路径不计为本次重新点击。
- 旧版无新证据、指纹差异、祖先条件不符、来源不可验证或过期则自动全量。快速验证失败不得继续交付。若候选归档本身失效，须重新生成新候选并验收。不得手改运行号冒充通过。

## 自动归档与人工核验

在候选提交的干净工作树使用已登录的 gh。将下方 RUN_ID 换成真实候选运行编号。

```sh
python3 tools/release_flow.py archive RUN_ID
node tools/check-release-acceptance.mjs "v$(node -p "require('./package.json').version")"
```

本地试用包改用 python3 tools/release_flow.py trial RUN_ID 并在同一提交执行 npm run check:trial。GitHub 预发布使用 archive 和带 beta 后缀的正式版本记录。脚本不覆盖已有不同记录。首次归档后请检查 docs/acceptance 下对应的 Markdown 和路径 JSON。

- 逐项核对本次差异、交叉用例、不适用项、取消退回、导入恢复、统计和历史兼容。界面变化人工复查多屏宽截图。将人工核查范围、结果与限制追加在 Markdown 末尾，不改机器证据或新增二级标题。未核验项不得标为通过，适用项有遗漏时停止发布。
- 只暂存本次记录、路径清单。按 docs/TESTING.md 先核对候选清单变化，再在仓库根目录用下列命令更新快照。审核 git diff --cached 后单独提交归档。纯归档提交可随 main 一次快进推送，无需重复触发候选分支的 CI。

```sh
git ls-files -z -- . ':(exclude)docs/candidate.sha256' | xargs -0 sha256sum >docs/candidate.sha256
sha256sum -c --quiet docs/candidate.sha256
git add docs/candidate.sha256
git diff --cached --check
```

## 发布

经授权后快进到 main 或原预发布入口。新标签发布前需通过 test、四级格式检查、候选证据与构建摘要校验。已发布的版本不重建。正式发布后验证 Latest、非草稿和非预发布，预发布不得取代 Latest。逐个下载五个附件，核对包摘要、源码、说明、Excel 模板和标签目标。保留历史版本及开发分支。

## 新缺陷及自动化自检

- 失败即停止发布，保留失败任务和最小复现。按现行规则可确定的缺陷直接修复、增加回归，再执行全量。尚需业务判断的先确认。修复期间原候选失效。
- tools/test_release_flow.py 在临时副本中注入示例项目误计、错误千分位被接受两个缺陷，必须由对应断言检出。另验漏项、重复、恢复失败、版本元数据和工作流变化。任何缺项都不得用调低基线解决。
- 无法直连 Actions 附件存储时，归档脚本可从同一成功运行的 test 日志读取校验过的副本，仍要求原始验收附件存在且未过期。
