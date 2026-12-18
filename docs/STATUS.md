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

# 当前交接

- 主版 V138.13.4。合并 V138.13.3 收汇计划候选版。详见 [更新说明](releases/v138.13.4.md)。
- V138.13.1 修复最远已达节点和阶段联动，执行计划、实际收汇、交付共用显示条件。详见 [更新说明](releases/v138.13.1.md)。
- 先执行 node tools/check-agent.mjs。完整基线参见 [测试说明](TESTING.md)，最近一次远端结果以该提交的 Actions 为准。公开仓库可直接读取，写入需单独授权。
- 后续任务中断前请将下面模板填入工作分支，连同代码一起提交并在授权范围内推送。若未合并，交接链接指向该分支。访问 main 看不到其他分支的未合并进展。

## 续作记录模板

任务及验收条件 ｜ 工作分支与起始提交 ｜ 已修改文件和原因 ｜ 最小复现步骤 ｜ 已执行命令及结果 ｜ 未验证项或阻塞 ｜ 下一步与回退方法

### 当前工作分支记录（待合并打包至下一版本）
- **分支与基线**：`ui/empty-receipt-placeholder`（基于 `origin/main` `2c4faa7`，已完成 `V138.13.0` 版本号升级与发布说明准备，待合入 `main` 触发 GitHub Actions 自动发布）。
- **已合入本分支的改动**：
  1. 隐藏「实际收汇」无到账记录时的空白明细容器（`dist/theme.css`、`docs/UI_GUIDELINES.md`）。
  2. 为一般项目在「营销关闭（转执行）」与「预算」之间新增「项目执行主要成员名单」（`reviews.transfer.executionMembers`），不建立 `deliveryTeam` 项目组，支持与「项目营销主要成员名单」双向带入、带入后自由增删、详情展示、备份合并与表单目录定位（`dist/history.mjs`、`dist/ui-teams.mjs`、`dist/app.mjs`、`dist/view-history.mjs`、`dist/submit-filing.mjs`、`dist/ui-finance.mjs`、`dist/backup-data.mjs`、`dist/historical-xlsx.mjs`、`tests/rules.test.mjs`、`docs/DATA_DICTIONARY.md`）。
  3. 优化「收汇计划」卡片化视觉分隔与编号（`第 N 笔收汇计划`），并将「按计价基数和比例计算（可选）」内嵌为卡片内浅蓝子区（`dist/theme.css`、`docs/UI_GUIDELINES.md`）。
  4. 优化分包竣工结算逻辑与币种：存在分包合同时，「竣工结算完成年月」改为系统只读自动同步（全部应结分包完成结算后自动取最晚结算年月，存在未结分包或后续新增分包时显示「待完成（已结算 X / Y 份）」并自动回退节点待完成；无分包明细的历史项目与已归档关闭项目向后兼容）；同时「按分包合同办理竣工结算」与「更正竣工结算」全入口支持独立选择「结算币种」（美元/欧元/人民币），不再锁定与分包合同币种一致（`dist/ui-contracts.mjs`、`dist/contracts.mjs`、`dist/app.mjs`、`dist/history.mjs`、`dist/submit-history.mjs`、`dist/theme.css`、`tests/rules.test.mjs`、`docs/DATA_DICTIONARY.md`）。
- **已验证范围**：`python3 tools/check.py`、`node tests/static.cjs`、`node tests/cross-model.mjs`、`node tests/boundaries.mjs`、`tests/lifecycle/{orders,dates,relations,cancel}.mjs`、`tests/lifecycle/browser.mjs`（156/156 路径全通过）、`tests/visual-cross.cjs`（72/72 组合全通过）、`tests/vendors.cjs`、新功能专项 Chromium 端到端及 1440/1024/390 多宽度截图核对均通过；`tests/browser.cjs`、`tests/receipts.cjs`、`tests/plan-first.cjs`、`tests/smart.cjs` 离线包模式全通过（网页模式受本地沙箱 Python HTTP 服务超时限制，需在合并前由 GitHub Actions Ubuntu 24.04 + Node 24 完整跑通 `npm test` 门禁）。

## 试用分支 V138.14.0-beta.1

项目按阶段管理。统一项目录入入口，隐藏来源分类。备注仅按非空卡点或中高风险告警。折算框仅在非美元币种下显示，保留原有必填规则。 详见[试用说明](releases/v138.14.0-beta.1.md)。
