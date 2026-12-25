# 系统架构与问题定位

当前为浏览器端模块应用。index.html 加载 app.mjs，theme.css 提供统一样式。dist 是可维护源目录。生成的 Open-Offline.html 由打包器整合，禁止只在生成物中修复问题。

|定位问题|优先阅读的模块（均在 dist，扩展名 .mjs）|
|---|---|
|页面导航、事件、保存|app、storage、form-index|
|项目类型、节点、待办|catalog、workflow、project-state、lifecycle|
|新建、历史录入、推进|submit-filing、submit-history、submit-progress、history、progress|
|日期、退回、审批金额|corrections、finance、operations|
|计划、实际、收汇分配|delivery、delivery-rows、receipt-allocation、ui-allocation|
|分包及驾驶舱|contracts、vendor-totals、view-vendors、view-dashboard|
|计划矩阵|comparison、matrix-timeline、ui-matrix、view-matrix|
|文件交换|historical-xlsx、backup、backup-data|

## 从点击到刷新

1. app.mjs 负责事件和路由。先找 data-action 或字段名，再查 view-* 和 ui-* 的渲染与动态字段。
2. submit-* 读取草稿，history、progress、corrections 等处理校验与更新。model.mjs 是模块导出入口。定位问题先分别复现首次提交和编辑重存。
3. storage.mjs 规范化集合并保存，失败时不要把草稿当作已保存。刷新后对照原始记录和 workflow 派生的待办。
4. 统计异常先核实合同币种、日期、样例标记和业务部门，再查 operations、vendor-totals 及各视图。计划错位先核对批次标识和实际月份。

## 边界

仓库根目录 index.html 仅用于 GitHub 快照入口，开发服务直接指向 dist。离线 HTML 来自 tools/build.py，模块依赖受打包器限制，见 README。tests/fixtures/v138.9.html 仅作迁移输入，不可当作当前源码。没有服务端账户、权限或数据库。本工程不依赖任何聊天记录或专用 AI 服务运行。

## 试用分支 V138.14.0-beta.1

intakeNode 保存首次录入节点，编辑不变。旧数据缺失时由 firstRecordedNode 读取兼容字段。history 用于保留已有节点和计划信息。原有 Excel 列名继续接受。 详见[试用说明](releases/v138.14.0-beta.1.md)。

## 对外合同修订及追加生效

见[主版填报、金额时序及验证范围](CONTRACT_REVISIONS.md)。
revisions.mjs 计算逐月合同额和调减告警，ui-revisions.mjs 提供推进和编辑共用控件，operations.mjs 校验逐笔净额。
finance.mjs 的 signingIssues 供推进、历史填报、编辑与导入共用，按原合同及同次表单内调整核对。
history.mjs 的 intakeNodes 用于首次表单、项目级别联动和手工保存检查，后续编辑走完整节点清单。

### V138.16.1-beta.1

表单提交前检查项目快照，写入前比较台账原文。支持 BroadcastChannel 与 Web Locks 时，多页表单在同一来源按存储键串行提交。

### 生效和收汇折美元

ui-finance 负责生效折算预填和币种联动，operations 负责折算值校验和年度汇总，view-dashboard 切换汇总及原币。收汇折算独立于收汇抵扣。

## 验收卡片统一（V139.1.0）

ui-delivery.acceptanceFields 共用计划与实绩表单，actions-delivery 负责按阶段带入。delivery.updateAcceptance 使用同一草稿校验两阶段，delivery-rows.singleAcceptance 用于矩阵和详情的合并展示。
