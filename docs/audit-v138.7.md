# V138.7 收汇试用分支
原版及试用版各自保存独立台账。将 V138.6 导出的 JSON 副本导入本版，避免两边同时更新。返回原版可直接打开原文件。若需保留试用期间新增记录，先分别备份两个版本并核对差异，在独立副本试导入。不要直接覆盖生产台账。
自动分配先保留所有已有分配，再按界面到账顺序及合同计划行序分配同币种余额。已有手工分配的同笔同项不重复追加。未分配余额保留。撤销仅作用于本次编辑中最近一次自动新增的分配行，保存前可手改。旧比例记录先转换为金额记录。未修改模板或备份格式。
专项测试用 Chromium 和隔离样例。构建后设置 CHROME，执行 node tests/smart.cjs，再执行 node tests/rollback.cjs 旧版HTML路径 build/screens/offline-sample.json。结果见 browser.txt。未连接 OA。
源包中的 history.bundle 可用 git clone history.bundle work 恢复本地版本库。baseline-v138.6 分支对应原始源包，feature/receipt-allocation 为本次试用版本。
