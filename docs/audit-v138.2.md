# 国际项目动态管理 V138.2｜重构与验收报告

基线为 V138.1。保留原始数据键、备份格式、工作簿列及金额和节点规则。V138.1 的审计文件仅供追溯。本轮没有向 OA、GitHub 或线上试用站发布，也没有写入真实台账。

## 改动与定位

生产代码由 10 个模块拆分为 44 个原生 JavaScript 模块。model.mjs 为稳定的具名导出入口，旧调用方可继续导入。app.mjs 负责启动、导航、弹窗、部分表单和事件协调，仍有 1742 行。原先分散在大文件中的逻辑现可按业务定位。统一了模块格式。前端无新增运行时依赖。

|问题|先查 dist 下的文件|后续排查|
|---|---|---|
|阶段、节点适用性、最远节点|catalog、project-state、workflow|history、lifecycle|
|历史录入、统一编辑|view-history、ui-history、submit-history|history、corrections|
|新备案、推进、退回|submit-filing、view-progress、submit-progress、submit-node|progress、corrections|
|金额、毛利率、概预算调整|ui-finance、finance、money-input|lifecycle、corrections、history|
|生效、签约统计|operations、view-dashboard|view-ledger、view-details|
|分包、竣工结算|ui-contracts、actions-contracts、contracts|submit-execution、project-state|
|分批交付及收汇|delivery-rows、delivery、ui-delivery|actions-delivery、submit-execution|
|成员及跟进|teams、ui-teams、follow-up|app、view-details|
|里程碑、计划矩阵、告警|comparison、view-matrix、matrix-timeline、ui-matrix|workflow、app|
|Excel、JSON、持久化|historical-xlsx、backup、backup-data、storage|history、delivery|

以上文件扩展名为 .mjs。新增规则时先明确正常推进、历史补录及旧数据豁免的适用边界，再补 tests/matrix.mjs 和 tests/browser.cjs。禁止在各页面分别复制同一金额或时序判断。构建脚本按依赖图生成离线包，遇到循环依赖或未接入的模块会中止。

## 真实浏览器发现

已履约关闭的项目仍可补录部分交付记录。原详情按钮写着“推进节点”，容易被理解为继续走流程。现在详情入口和弹窗标题均为“补录交付记录”，保存按钮为“保存交付记录”。主流程仍锁定。营销终止的项目按既有适用条件处理。

## 验收证据

在隔离测试目录中使用 Linux 无头 Chromium 131.0.6778.0，分别运行本机 HTTP 站点和 file 协议离线 HTML。测试用合成项目，两次运行使用相互隔离的浏览器上下文。通过实际页面控件提交，批量填表部分使用 DOM input、change 事件。检查保存后浏览器存储、重载结果、未捕获异常和资源请求。日志见 browser.txt，界面截图见 screens 目录。

|检查项|范围与结论|
|---|---|
|历史最远节点|一般项目 12、重点项目 13、小额纯贸易 11 个下拉选项。再展开营销终止前置分支，合计 48 个样例，每种运行方式各执行一次。|
|首次保存与编辑|逐例验证实际选项、最远节点、负责人修改、原节点保留和刷新。每端 48 例。|
|继续推进|每端 30 个开放样例，逐个选择一个可用后续节点，提交并刷新核对。未穷举所有跳转组合。|
|已关闭|每端 18 个样例，检查正常推进按钮不可用。出现补录入口时核对标题和主节点选项。业务层另测直接提交会被拦截。|
|新备案|浏览器实测备案、修改负责人、立项默认月份和提交。另在模型层验证三类项目共 29 个编辑检查点。|
|概算和预算调整|重点项目最远节点为预算，在两张调整卡片各录入 110 美元、毛利率 9%，保存再修改负责人，核对两笔调整金额仍为 110。|
|分包独立保存|逐份保存四份，录入第五份未保存时刷新，核对仍有四份。|
|文件与回退|真实下载 JSON 及 Excel，分别清空测试上下文数据再上传，检查恢复的负责人或立项年月。另验证退回立项并重载。|
|界面|1440×900 桌面截图，390×844 窄屏检查编辑弹窗横向溢出，滚动后检查操作栏位置。|
|构建和规则|14 项独立测试、模块链接、静态名称检查、模拟表单回归、同环境连续两次构建哈希相同。两套压缩包的 HTML 和 Excel 内容分别一致。|

## 交接边界

建议进入公司隔离试用环境。未在公司 OA、真实 Windows/macOS 桌面浏览器或 Safari 上运行。真实数据迁移、所有批次和币种组合、多人覆盖冲突、超大文件性能、权限和日志需由 IT 在目标环境验收。部署静态文件后数据仍存放在各自浏览器，未增加共享数据库。安装与回退步骤详见 README.md。
