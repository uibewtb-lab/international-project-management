# 回归与交付

每次交付测试版（含本地试用包和预发布）及正式版均须满足[主版四级验收标准](RELEASE_ACCEPTANCE.md)，覆盖全部入口、全部适用操作、业务规则有限穷举及新增功能与全部既有功能交叉回归。逐级提交证据，缺项或失败暂停交付。试用包交付前必须执行 npm run check:trial，禁止直接交付内部构建。

## 在干净克隆中运行

从根目录执行。使用 Node 24、Python 3.12、已安装的 Chromium 或 Chrome。首次安装依赖需可用软件源。测试数据为合成样例，勿使用个人浏览器配置。端口和平台说明见 README。

```sh
node tools/check-agent.mjs
npm ci --ignore-scripts
python3 -m pip install -r requirements.txt
python3 tools/check.py
export CHROME="$(command -v google-chrome || command -v chromium)"
WORKERS=2 npm test
```

若浏览器未在 PATH 中，直接将 CHROME 设为可执行文件绝对路径。旧版基准默认在 tests/fixtures/v138.9.html，来自原 V138.9 离线包。仅专项复现时用 LEGACY_HTML 覆盖。不可指向本次生成的 HTML 冒充旧版。CI 由 .github/workflows/regression.yml 在推送、PR 或手工触发时执行，不发布站点。

## 结果判读

|范围|入口和证据|V138.12.1 参考范围|
|---|---|---|
|源码及构建|tools/check.py、tests/static.cjs|模块闭合、打包可复现、模板一致|
|基础浏览器|tests/browser.cjs|web 和 offline 各 48 项|
|规则及模型|rules.test.mjs、matrix.mjs、cross-model.mjs|22 项规则、72 个模型场景，不能替代点击验证|
|业务流程|tests/cross.cjs|[生命周期交叉回归](LIFECYCLE_TESTS.md)，三条路线各 51 条及旧版迁移 3 条，另测状态图、日期、跨模块排列及取消|
|执行与财务|plan-first、receipts、smart、vendors 脚本|计划与实际顺序、追加到账、分配及分包统计|
|边界|tests/boundaries.mjs|日期、浮动金额、生效、收汇及 1440 种操作顺序组合|
|视觉交叉|tests/visual-cross.cjs|72 个组合、432 张截图，自动几何检查不等于逐张人工验收|

先看退出码及第一条错误，再查 build/screens、build/visual72 和控制台。可在构建后用 node tests/cross.cjs new legacy、node tests/vendors.cjs 单独复现。修复后重跑整套。数量随功能变化更新，禁止只按总数判定成功。发布记录须写明浏览器、分支、未验平台、已知差异及测试素材来源。

## 业务验收

按 [规则矩阵](BUSINESS_RULES.md) 逐项核对。每个级别都要验证新备案推进和编辑、历史各起点首次保存、编辑和后续逐项推进。终止和关闭起点检查重开。补测反向日期改动、取消、退回重办、刷新、导入导出、矩阵、告警和跨币种统计。新增规则同时增加正反例。截图只使用模拟数据。

docs/candidate.sha256 是发布快照。通过验收后仅针对有意改动更新清单，先审查差异，不要用重生成清单掩盖失败。
tests/cross.cjs 对首次编辑的合成样本额外检查跨节点往返、表单值保留与未保存状态隔离。

V138.13.2 起，tests/cross.cjs 每次编辑后对照台账和详情待办，手工路径先预决算后分包结算，导入路径保留相反顺序。tests/lifecycle/relations.mjs 对照无合同、未结、部分结算、全部结算和免办。

V138.13.3 起，tests/receipts.cjs 在网页与离线环境验证四笔逐笔保存、直接刷新、确认计划、分配到账、新增第五笔到账及拦截调低已分配应收金额。

V138.13.4 在 rules.test.mjs 中覆盖三类项目的概预算及调整毛利率显示，含零值。

V138.13.4 增加跨币种抵扣及导出重导、历史概算豁免与正常立项比较测试。

## 试用分支 V138.14.0-beta.1

npm test 增加 tests/entry.cjs，在 1440、1024、390 像素下切换四组币种。tests/rules.test.mjs 覆盖卡点、风险等级、协调事项和旧备注。 详见[试用说明](releases/v138.14.0-beta.1.md)。

## 分批填报回归
tests/entry.cjs 覆盖三种视口下计划及实际五类节点的按钮位置、连续新增和移除后再新增。

tests/browser.cjs 对推进、录入、编辑的概预算金额、币种、折合美元金额与毛利率进行浏览器位置断言，覆盖美元与欧元。

## 转平台项目

tests/platform.cjs 覆盖未定级及三种级别的所有可选节点建档、备份结构检查、补录，以及无签约日期时的发货计划、实际批次和矩阵。

## V138.14.0-beta.5

浏览器核验同月两次调整、移除未保存行、推进追加、编辑中间记录、签约记录位置及无原因分配保护。Excel验证多次调整往返。

履约关闭回归：三类项目各检查六类实绩，覆盖倒序、同月及多批次。浏览器推进时验证晚收汇阻止提前关闭且不写入；验证分包合同补录、更正与竣工结算的关闭上限。

## 对外合同修订及追加生效

见[主版填报、金额时序及验证范围](CONTRACT_REVISIONS.md)。

合同修订回归检查同月多次增减及原审批顺序，浏览器刷新后复核先批预算、合同修订、再次审批的完整历史和核对依据，截图检查 390、1024、1440 像素宽度。

签约分界回归覆盖三类项目、同月及跨月、签约改早、退回重办、已签约增改删除拦截、采购成本变化仅调整预算毛利率、旧概算保留、Excel 日期冲突、编辑和推进控件及详情刷新。
tests/revisions.cjs 在 390、1024、1440 像素宽度验证大额输入聚焦时按钮间距，检查两种表单的修订目录及提示移除。
浏览器加入 48 条转平台路径。每次节点推进后若该节点允许退回，执行退回、刷新、重办并核对节点及签约金额。

204 条路径均需完成终态退回、重办、JSON 导出清空恢复并重新打开编辑。在每次编辑刷新后核对签约额、计划比较、告警和取消后的存储数据。对每个快照按原币金额 100 分别模拟 -101、-5、0、+5，检查未签约及过度调减拦截、合法修订的统计、历史、分包、预算、生效、备份和计划不变性。快照交叉用例属于规则模型，单独计数。
逐条测试最远节点建档后的首次退回与历史补正，包括独立历史结算。
签约核验在 rules.test.mjs 检查五入口、三类项目、上下边界、重办和跨币种，cross.cjs 实测推进与编辑拒绝越界后不写入，regression.mjs 核对 Excel 往返。
四卡片与模板下载在三种宽度下实测。按项目级别比对分组后的可选节点，继续执行 204 条路径，包含未签约即终止、已关闭重开及编辑切换。

### V138.16.1-beta.1

npm test 增加 tests/patch16.cjs，使用环回地址提供单文件离线构建，实测两种生效方式、旧数据告警、调减、真实剪贴板、三种币种筛选图表和双窗口保存。tests/cross.cjs 在每个编辑检查点增验四类金额及两种生效表示的等价性。

### 生效和收汇折美元

tests/patch16.cjs 实测旧记录、预填、人工修改、实际收汇、推进撤销、年度汇总和原币切换。tests/cross-model.mjs 在 72 组交叉组合核查折算、原币及签约额和计划。tests/regression.mjs、tests/receipts.cjs 检查 Excel 往返和跨币种抵扣。

tests/patch16.cjs 覆盖三种币种的全额推进、清空拦截、无比例、编辑修订、反选恢复及明细互斥。tests/cross-model.mjs 在 72 组中增加单笔全额美元汇总。

## 验收卡片统一（V139.1.0）

tests/unified-acceptance.cjs 验证单次验收、完成日期更正、分阶段冲突、矩阵匹配及分包列对齐。tests/plan-first.cjs 验证同名不同阶段批次重开和矩阵取数。tests/cross.cjs 保留两阶段分别推进、编辑、刷新路径。

本次开发分支验证通过 python3 tools/check.py、node tools/check-agent.mjs 和 npm test。Linux Chromium 在 1440、1024、390 宽度核对卡片及结算列。浏览器路径 204 条、编辑刷新 2835 个检查点、退回重办 900 对，含 V138.9 三条迁移。当前环境禁止 file 协议，测试时用临时本机 HTTP 服务提供构建所得 Open-Offline.html 与旧版夹具，未验证原生系统双击打开。
