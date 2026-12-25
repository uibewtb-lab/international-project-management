# 数据字典

## 节点编码表

项目的 nodes 保存实际节点时间。键名与交付批次集合名称不完全一致。

|节点键|业务名称|交付明细集合|
|---|---|---|
|filed|备案|—|
|approved|立项|—|
|salesTeam|成立推销项目组|—|
|estimate|概算|—|
|signed|对外合同（签约）|—|
|effective|生效|—|
|transfer|营销关闭（转执行）|—|
|terminate|营销关闭（终止）|—|
|deliveryTeam|成立执行项目组|—|
|budget|预算|—|
|training|培训|training|
|factoryAcceptance|工厂验收|factory|
|shipment|发货|shipments|
|acceptance|临时验收／功能验收|provisional|
|settlement|竣工结算|—|
|forecast|预决算|—|
|finalAcceptance|最终验收|finalAcceptance|
|final|决算|—|
|close|履约关闭|—|

## 项目对象核心字段

浏览器存储键 intl-project-desk-v1，内容为项目数组序列化后的 JSON。完整备份外层包含 format、exportedAt、projects。下表是维护所需核心字段，旧记录可缺少可选对象。不能据此直接生成强制非空的数据库表。

|字段或路径|结构和用途|
|---|---|
|id / name|项目标识与名称。名称可变，关联记录优先保留稳定标识。|
|department / oaReference|地区部与 OA 备案编号，参与备份匹配。|
|level / businessCategory|项目级别与主业类别。级别决定适用节点，主业用于分类。|
|country / owner / manager|国别、业主、负责人。|
|nodes / plan|实际节点及计划映射。节点键见上表。两者分别维护。|
|history|历史补录元数据。不能仅凭日期为空推断项目尚未推进。|
|teams / reviews|人员与审批记录，按节点索引。一般项目不建立项目组，营销主要成员存于 `reviews.approved.marketingMembers`，转执行后的项目执行主要成员存于 `reviews.transfer.executionMembers`（支持与营销主要成员双向带入与自由增删）。|
|financialAdjustments|按 estimate、budget 索引，含 month、amount、currency、profitRate。|
|contract|实际对外签约 amount、currency、usd。金额为原币单位。美元取 amount，其他币种取 usd 参与折美元汇总。|
|effectiveActualMoney / effectiveEvents|生效汇总与分笔事件。有明细时防止重复叠加旧汇总。|
|subcontracts[]|合同 id、vendor、title、month、currency、amount、status 等。settlement 记录结算（含独立结算币种 `currency`，历史旧记录未保存时回退合同币种）、settlementExemption 表示例外。存在分包合同时，项目级 `nodes.settlement` 自动取全部应结分包的最晚结算年月，未全部结清时保持待完成。|
|deliveryPlan / deliveryActuals|按明细集合分类保存计划、实际。另有 receipts 表示收汇。|
|deliveryActuals.receipts[].allocations[]|planId 指向应收计划，amount 表示分配金额。保留原始到账，分配不增加现金流。|
|progressNotes|risk、blocker、issue。旧 coordinate 和历史备注由 follow-up 兼容处理。|
|nodeRollbacks[]|退回记录含 key、completed、month、reason 及相关快照。不能替代用户操作审计。|

## 数据完整性检查

storage.mjs 读取时检查集合及每项的 id、nodes、plan。规范化会同步交付计划、分包结算。新增字段应同步核对表单回填、保存、刷新、备份合并、Excel 映射、详情与统计。涉及金额的比较与分配应遵循现有按分计算逻辑。

备份匹配按同一 id，或同地区部下 OA 编号或项目名匹配。重名项目必须核对预览。backup-data 的 mergeFields 对生效事件、收汇计划确认和分配数组有专门处理，不能对所有字段统一做浅合并。导入前后比对各币种签约额、净生效额、收汇余额、分包合同数和完成年月。

## 试用分支 V138.14.0-beta.1

intakeNode 保存首次录入节点，编辑不变。旧数据缺失时由 firstRecordedNode 读取兼容字段。history 用于保留已有节点和计划信息。原有 Excel 列名继续接受。 详见[试用说明](releases/v138.14.0-beta.1.md)。

## 转平台项目

history.platformTransfer 为布尔值，仅旧平台转入时写入 true。允许地区部、国别和级别为空字符串。

## V138.14.0-beta.5

financialAdjustments.estimate与budget沿用原来的最新记录结构。earlier数组按年月升序保留此前调整，同月按登记顺序。receiptPlanChanges的reason允许空字符串。

## 对外合同修订及追加生效

见[主版填报、金额时序及验证范围](CONTRACT_REVISIONS.md)。
contractRevisions 按签署顺序保存 id、month、currency、delta、note。delta 为零表示条款修订，负值表示调减。priorEvents 仅在同月调减时留存既有生效明细。旧记录缺少该数组时仍按原合同计算。
金额修订的 budgetChecks 保存核对依据 note、核对年月 month 和被核对的合同及预算口径 basis。
signingOrigin 固定首次入口，filing 和 A 严格，B、C、platform 豁免。旧项目优先转平台标记，再按 intakeNode 或历史节点推断，终止和关闭视为 C。Excel 导出新增首次录入入口代码和概算调整折合美元金额列（按调整顺序的 JSON 数组），旧模板无标记时按导入类别。financialAdjustments.estimate.usd 保存可选折美元值。
卡片 B 在首次保存时根据阶段写入 B 或 C，保留原有签约豁免与 Excel 兼容。首次录入的 intakeRoute 仅供校验，不覆盖既有 signingOrigin。

### V138.16.1-beta.1

存储字段不变。effectiveActualMoney 与 effectiveEvents 按相同的生效上限核验。编辑快照仅在当前页面内存中维护。

### 生效和收汇折美元

effectiveActualMoney.usd、effectiveEvents[].usd 与 deliveryActuals.receipts[].usd 为可选正数，最多两位小数。撤销方向由原币金额符号决定。Excel 单笔列为实际生效折合美元金额，生效明细第 4 段可选填美元额，到账行第 7 段可选填美元额，导出的收汇明细 JSON 保留 usd。沿用现行导入模板。

fullEffective 仅为填报开关，不改变旧记录。保存使用 effectiveActualMoney 的原币金额、币种和折算金额。

## 验收卡片统一（V139.1.0）

验收计划和实际共用阶段选择器。临验／功能验收写入 provisional，一次验收及终验写入 finalAcceptance。整项完成仍为 nodes.acceptance 和 nodes.finalAcceptance。无独立临验明细或计划、两节点同月且有终验计划或实际时按一次验收展示。
