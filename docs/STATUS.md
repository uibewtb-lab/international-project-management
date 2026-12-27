# 当前交接

- 后续交付使用[并行回归与发布操作](RELEASE_FLOW.md)。此次仅改测试和交付流程，正式版仍为 V139.0.3。

- V139.0.3 正式版基于 V139.0.2（0333132），沿用试用版 32d0f0f 的五项修复。分支 release/v139.0.3，见[发布说明](releases/v139.0.3.md)。

- V139.0.3-beta.1 基于 V139.0.2（0333132），分支 trial/v139.0.3-beta.1。仅供试用，见[试用说明](releases/v139.0.3-beta.1.md)。

- V139.0.2 基于 V139.0.1（2c79515），分支 release/v139.0.2。六项修复见[发布说明](releases/v139.0.2.md)。正式发布状态以 GitHub Releases 为准。

- V139.0.1 以 V139.0.0 为功能基线，只调整国内分包合同操作列。V139.1.0 为历史版本，其验收合并方案已撤回。[升级说明](releases/v139.0.1.md)

- feature/unified-acceptance 基于 V139.0.0。合并验收填报卡片，适配单次验收、分阶段验收与分包操作列。纳入 V139.1.0。[相对 V138.16.0 的完整更新](releases/v139.1.0.md)。

- V139.0.0 基于 V138.16.0，整合至 V138.16.1-beta.2（39aa7c3）。[变更与升级说明](releases/v139.0.0.md)。交付状态以 GitHub Releases 为准。

- V138.16.1-beta.2 在 feature/actual-usd 开发，基于 c90c615。同一开发分支新增全额生效与必填核验，通过 trial/20261218-updates 预发布，交付状态以 GitHub Releases 为准。见[变更](releases/v138.16.1-beta.2.md)。
- V138.16.1-beta.1 基于 483ce7f，分支 fix/v138.16.1-beta.1。五项修复，交付状态以 GitHub 预发布为准。

- V138.16.0 基于主版 99a39ec，整合 feature/signing-estimate-limit 的签约偏差核验及四卡片录入。见[更新与升级说明](releases/v138.16.0.md)。正式交付状态以 GitHub Releases 为准。

- V138.15.0 基于 84d5539，feature/contract-revisions。见[四级验收](acceptance/v138.15.0.md)及[变更](releases/v138.15.0.md)。

- 主版 [V138.14.1](releases/v138.14.1.md) 整合 trial/20261218-updates（e989a0d）及其三个修复分支，配套同版本 Excel 模板。
- 上一正式版 V138.14.0。已整合五个试用版本，详见[更新说明](releases/v138.14.0.md)。
- V138.13.1 修复最远已达节点和阶段联动，执行计划、实际收汇、交付共用显示条件。详见 [更新说明](releases/v138.13.1.md)。
- 先执行 node tools/check-agent.mjs。完整基线参见 [测试说明](TESTING.md)，最近一次远端结果以该提交的 Actions 为准。公开仓库可直接读取，写入需单独授权。
- 后续任务中断前请将下面模板填入工作分支，连同代码一起提交并在授权范围内推送。若未合并，交接链接指向该分支。访问 main 看不到其他分支的未合并进展。

## 续作记录模板

任务及验收条件 ｜ 工作分支与起始提交 ｜ 已修改文件和原因 ｜ 最小复现步骤 ｜ 已执行命令及结果 ｜ 未验证项或阻塞 ｜ 下一步与回退方法

### 历史分支记录
- **分支与基线**：`ui/empty-receipt-placeholder`（基于 `origin/main` `2c4faa7`，已完成 `V138.13.0` 版本号升级与发布说明准备，待合入 `main` 触发 GitHub Actions 自动发布）。
- **已合入本分支的改动**：
  1. 隐藏「实际收汇」无到账记录时的空白明细容器（`dist/theme.css`、`docs/UI_GUIDELINES.md`）。
  2. 为一般项目在「营销关闭（转执行）」与「预算」之间新增「项目执行主要成员名单」（`reviews.transfer.executionMembers`），不建立 `deliveryTeam` 项目组，支持与「项目营销主要成员名单」双向带入、带入后自由增删、详情展示、备份合并与表单目录定位（`dist/history.mjs`、`dist/ui-teams.mjs`、`dist/app.mjs`、`dist/view-history.mjs`、`dist/submit-filing.mjs`、`dist/ui-finance.mjs`、`dist/backup-data.mjs`、`dist/historical-xlsx.mjs`、`tests/rules.test.mjs`、`docs/DATA_DICTIONARY.md`）。
  3. 优化「收汇计划」卡片化视觉分隔与编号（`第 N 笔收汇计划`），并将「按计价基数和比例计算（可选）」内嵌为卡片内浅蓝子区（`dist/theme.css`、`docs/UI_GUIDELINES.md`）。
  4. 优化分包竣工结算逻辑与币种：存在分包合同时，「竣工结算完成年月」改为系统只读自动同步（全部应结分包完成结算后自动取最晚结算年月，存在未结分包或后续新增分包时显示「待完成（已结算 X / Y 份）」并自动回退节点待完成；无分包明细的历史项目与已归档关闭项目向后兼容）；同时「按分包合同办理竣工结算」与「更正竣工结算」全入口支持独立选择「结算币种」（美元/欧元/人民币），不再锁定与分包合同币种一致（`dist/ui-contracts.mjs`、`dist/contracts.mjs`、`dist/app.mjs`、`dist/history.mjs`、`dist/submit-history.mjs`、`dist/theme.css`、`tests/rules.test.mjs`、`docs/DATA_DICTIONARY.md`）。
- **已验证范围**：`python3 tools/check.py`、`node tests/static.cjs`、`node tests/cross-model.mjs`、`node tests/boundaries.mjs`、`tests/lifecycle/{orders,dates,relations,cancel}.mjs`、`tests/lifecycle/browser.mjs`（156/156 路径全通过）、`tests/visual-cross.cjs`（72/72 组合全通过）、`tests/vendors.cjs`、新功能专项 Chromium 端到端及 1440/1024/390 多宽度截图核对均通过；`tests/browser.cjs`、`tests/receipts.cjs`、`tests/plan-first.cjs`、`tests/smart.cjs` 离线包模式全通过（网页模式受本地沙箱 Python HTTP 服务超时限制，需在合并前由 GitHub Actions Ubuntu 24.04 + Node 24 完整跑通 `npm test` 门禁）。

## 试用分支 V138.14.0-beta.1

项目按阶段管理。统一项目录入入口，隐藏来源分类。备注仅按非空卡点或中高风险告警。折算框仅在非美元币种下显示，保留原有必填规则。 详见[试用说明](releases/v138.14.0-beta.1.md)。
