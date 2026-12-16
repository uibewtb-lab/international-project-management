from pathlib import Path
import base64
import re
import subprocess
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

root = Path(__file__).resolve().parents[1] / "build"
(root / "package").mkdir(parents=True, exist_ok=True)
destination = root / "package" / "Open-Offline.html"
dist = root.parent / "dist"

def asset(name):
    return (dist / name).read_bytes()

imports = re.compile(r"^import\s*\{([^}]+)\}\s*from\s*['\"]\./([^'\"]+)['\"];\s*", re.M)
exports = re.compile(r"\bexport\s+(?=(?:async\s+)?(?:const|function)\s+)")
symbols = re.compile(r"\bexport\s+(?:async\s+)?(?:const|function)\s+([a-zA-Z_$][\w$]*)")
# Offline execution follows the same dependency graph as the browser.
sources = []
visiting = set()
facade = re.compile(r"^export\s*\{([^}]+)\};", re.M)

def visit(name):
    if name in visiting:
        raise ValueError(f"Circular dependency at {name}")
    if name in sources:
        return
    visiting.add(name)
    for _, path in imports.findall(asset(name).decode("utf-8")):
        visit(path)
    visiting.remove(name)
    sources.append(name)

visit("app.mjs")
assert set(sources) == {p.name for p in dist.glob("*.mjs")}
modules = []
template_bytes = asset("historical-import-template.xlsx")
template = base64.b64encode(template_bytes).decode("ascii")
for name in sources:
    source = asset(name).decode("utf-8")
    dependencies = {path for _,path in imports.findall(source)}
    assert dependencies <= set(sources[:sources.index(name)])
    public = symbols.findall(source)
    for group in facade.findall(source):
        public.extend(n.strip() for n in group.split(",") if n.strip())
    source = facade.sub("", source)
    source = imports.sub(lambda match: f'const {{{match[1]}}} = offlineModules[{match[2]!r}];\n', source)
    source = exports.sub("",source)
    source = source.replace("crypto.randomUUID()", "offlineId()")
    if name == "app.mjs":
        source = source.replace("'./historical-import-template.xlsx'",
            f"'data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,{template}'")
    modules.append(f"offlineModules[{name!r}] = (() => {{\n{source}\nreturn {{{','.join(public)}}};\n}})();")
bootstrap = ''''use strict';
const offlineModules = {};
const offlineId = () => globalThis.crypto?.randomUUID?.() ??
  Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)), b=>b.toString(16).padStart(2,'0')).join('');
'''
code = bootstrap + "\n".join(modules)
assert not re.search(r'</script',code,re.I)
script = root / "offline-bundle.js"
script.write_text(code,encoding="utf-8")
subprocess.run(["node","--check",str(script)],check=True)

markup = asset("index.html").decode("utf-8")
markup = markup.replace('<title>国际项目动态管理</title>', '<title>国际项目动态管理｜v138.12.1 离线版</title>')
markup = markup.replace('<link rel="stylesheet" href="./theme.css">', "<style>\n"+asset("theme.css").decode("utf-8")+"\n</style>")
markup = markup.replace('<script type="module" src="./app.mjs"></script>', """<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; connect-src 'none'; base-uri 'none'; form-action 'none'">""")
markup = markup.replace('<div>主版 V138.12.1<small>数据保存在当前浏览器</small></div>', '<div>主版 V138.12.1<small>数据保存在当前浏览器</small></div>')
markup = markup.replace('</body>','<script>\n' + code + '\n</script>\n</body>')
assert 'offlineModules' in markup and '历史项目录入' in markup and template in markup
destination.write_text(markup,encoding="utf-8")
print(destination)

readme = """国际项目动态管理工具 v138.12.1 离线版（{platform}）

1. {unpack}
2. 双击 Open-Offline.html，使用近期版本的 {browser} 打开。可在断网状态下使用，无需安装应用、启动服务器或登录。
3. 升级前请分别导出主版和试用版 JSON，保留原包。在独立浏览器配置中恢复最新完整备份并核对台账，切勿直接覆盖另一份有新增记录的台账。
4. 项目数据保存在当前浏览器。请从同一位置使用同一浏览器和同一用户配置打开应用。移动文件、更换浏览器、清除浏览数据或使用隐私浏览窗口都可能影响已有记录。
5. 在「项目台账」点击「导出 Excel」可按批量导入模板导出全部正式项目。点击「备份与导入」可下载 JSON 备份。换电脑、移动应用文件或更换浏览器前，请先备份。导入默认按备份中的有值字段更新已有匹配项目，并新增其他项目。确认前请先下载本机备份，并核对待更新的项目清单。本机独有项目会保留。
6. 在项目详情的「编辑信息 → 里程碑计划」填写执行计划。
7. 在「推进节点」逐笔登记分次生效或撤销。首次生效年月保留，分笔金额按实际月份统计。
8. 未有本地记录时，首次打开为空台账，线上版的项目数据不会自动迁移。历史项目可在「历史项目录入 → Excel 批量导入」中导入。压缩包里的 historical-import-template.xlsx 与本版页面下载的模板相同。
"""

for platform, unpack, browser in [
    ("Windows", "右键此 ZIP，选择「全部解压缩」，将文件解压到固定文件夹。", "Microsoft Edge 或 Google Chrome"),
    ("macOS", "在 Finder 中双击此 ZIP，将解压后的文件夹放在固定位置。", "Google Chrome 或 Microsoft Edge"),
]:
    name = f"International-Project-Management-v138.12.1-{platform}-Offline"
    archive_path = root / f"{name}.zip"
    with ZipFile(archive_path, "w", ZIP_DEFLATED) as archive:
        archive.writestr(ZipInfo(f"{name}/Open-Offline.html"),destination.read_bytes(),compress_type=ZIP_DEFLATED)
        archive.writestr(ZipInfo(f"{name}/historical-import-template.xlsx"),template_bytes,compress_type=ZIP_DEFLATED)
        archive.writestr(ZipInfo(f"{name}/README.txt"), readme.format(
            platform=platform, unpack=unpack, browser=browser
        ).replace("\n", "\r\n").encode("utf-8-sig"))
    print(archive_path)
