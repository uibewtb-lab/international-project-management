"""Independent coverage gates and archive generation for Project regression."""
import csv
import json
import re
from pathlib import Path
from regression import GROUPS, ROUTES, OUT, VERSION, require, tasks


def expected_paths():
    paths, transfers = set(), set()
    for level in ('一般项目', '重点项目', '小额纯贸易', ''):
        marketing = ['filed']
        if level != '小额纯贸易':
            marketing.append('approved')
        if level == '重点项目':
            marketing.append('salesTeam')
        marketing += ['estimate', 'signed', 'effective']
        for node in marketing + ['transfer','terminate','budget','settlement','forecast','final','close']:
            transfers.add(level + node)
            if level:
                for before in marketing if node == 'terminate' else ['']:
                    for route in ROUTES[:-1]:
                        paths.add((route, level, node, before))
        if level:
            for route in ('manual','excel','json','legacy'):
                paths.add((route, level, 'new', ''))
    with open('docs/lifecycle-baseline.csv') as f:
        for row in csv.DictReader(f):
            require(key(row) in paths, 'baseline lost')
    return paths, transfers


def key(row):
    return tuple(row[k] for k in ('route','level','furthest','before'))


def validate(data):
    expected, transfers = expected_paths()
    paths, platform, visual = data['paths'], data['platform'], data['visual']
    require(len(paths) == len(expected) == 204 and {key(r) for r in paths} == expected, 'incomplete routes')
    require(len(platform) == 48 and set(platform) == transfers, 'incomplete transfer entries')
    require(len(visual) == 72 and {v['id'] for v in visual} == set(range(1,73))
            and all(v['ok'] for v in visual), 'visual coverage')
    edits = undos = 0
    for row in paths:
        trace = row['trace']
        n = sum(t.endswith(' edit') for t in trace)
        require(row['ok'] and row['restored'] and n and row['revisionCases'] == row['signingCases'] == n*4, key(row))
        edits += n
        for i,t in enumerate(trace):
            if t.startswith('rollback '):
                require(trace[i+1] == 'redo '+t[9:]+' edit', t)
                undos += 1
    require(edits >= 2835 and undos >= 900, 'operation coverage')
    return edits, undos


def collect(groups, sha):
    logs, digests = {}, None
    for group in groups:
        part = json.loads((OUT/(group+'.json')).read_text())
        require(part['group'] == group and part['sha'] == sha, group)
        require(list(part['logs']) == tasks(group), 'command mismatch '+group)
        digests = digests or part['packages']
        require(digests == part['packages'], 'inconsistent builds')
        logs.update(part['logs'])
    require(set(digests)=={'Windows','macOS'}, 'missing packages')
    text = '\n'.join(logs.values())
    for marker in ['web PASS 48','offline PASS 48','Entry cards and currency switching PASS',
                   'PASS beta03 Excel 11 workbooks','PASS V139.0.2 browser 12 groups',
                   *['PASS beta03 edit split progress '+str(w) for w in (1440,1024,390)]]:
        require(marker in text, marker)
    if groups != GROUPS:
        return None, digests
    def counters(name):
        return {k:int(v) for k,v in re.findall(r'(\w+): (\d+)',logs['node tests/lifecycle/'+name+'.mjs'])}
    dates, relations, graph = map(counters, ('dates','relations','orders'))
    require(dates == dict(pair=25620,edit=2800,history=859,resave=1718,excel=859,multi=9), dates)
    require(relations == dict(contracts=216,delivery=126,finance=36,order=1080), relations)
    require(graph['states']>=9160 and graph['edges']>=33676, graph)
    boundaries = re.findall(r'Signing boundaries PASS (\d+)',logs['node --test tests/rules.test.mjs'])
    require(boundaries==['75'],boundaries)
    metrics = dict(dates=dates,relations=relations,graph=graph,boundaries=int(boundaries[0]))
    for marker in ['Lifecycle cancel PASS 12','PASS Excel signing origin','PASS revision matrix 729',
                   'PASS revision sequences x budget review 882',
                   '签约核验锁定首次入口','web provisional PASS','web finalAcceptance PASS',
                   'offline provisional PASS','offline finalAcceptance PASS','Cross-model PASS 72',
                   'Order permutations PASS 1440','PASS vendor dashboard','Patch16 PASS',
                   *['PASS subcontract columns and separate acceptance '+str(w) for w in (1440,1024,390)]]:
        require(marker in text, marker)
    rules = logs['node --test tests/rules.test.mjs']
    totals = dict(re.findall(r'\b(tests|pass|fail|cancelled|skipped|todo) (\d+)',rules))
    require(int(totals['pass']) >= 57 and totals['pass']==totals['tests']
            and all(totals[k]=='0' for k in ('fail','cancelled','skipped','todo')), totals)
    paths = []
    for route in ROUTES:
        rows = [json.loads(line) for line in logs['node tests/lifecycle/browser.mjs '+route].splitlines()
                if line.startswith('{')]
        require(all(row['route']==route for row in rows), route)
        paths.extend(rows)
    platform = [s[2:] for s in logs['node tests/platform.cjs'].splitlines() if s.startswith('转入')]
    visual = [json.loads(s) for s in logs['node tests/visual-cross.cjs'].splitlines() if s.startswith('{"level":')]
    units = re.findall(r"^test\('(139\.0\.[23] [^']+)'",Path('tests/rules.test.mjs').read_text(),re.M)
    require(len(units)>=7 and all(u in rules for u in units), 'patch rules')
    return dict(paths=sorted(paths,key=key),platform=sorted(platform),visual=sorted(visual,key=lambda v:v['id']),
                metrics=metrics, units=units, tests=int(totals['pass']), commands=list(logs)), digests


def generate(data):
    edits, undos = validate(data)
    full = data['full']
    link = f"https://github.com/{data['repo']}/actions/runs/"
    tag = 'v'+VERSION
    path = f'{tag}-paths.json'
    metrics = data['metrics']
    days, relations = sum(metrics['dates'].values()), sum(metrics['relations'].values())
    graph, boundaries = metrics['graph'], metrics['boundaries']
    counts = (len(data['paths'])+len(data['platform']), len(data['paths']),
              days+relations+boundaries, len(data['paths'])+len(data['visual'])+3+2+len(data['units'])+12+11+9)
    details = [
        '四个入口五类起点，三类项目及转平台未定级建档。完整路径按来源、级别、最远节点和终止前节点逐条核对。未定级仅适用建档。',
        f'编辑刷新 {edits} 次、退回重办 {undos} 对。核查恢复、终止和关闭。另测取消 12 项，网页及离线各 48 条。',
        f"逻辑测试覆盖日期 {days}、关联 {relations}、签约金额 {boundaries}。状态图 {graph['states']} 状态、{graph['edges']} 转换另计，不折算为浏览器执行数。",
        f"全流程 204、界面 72、分包 3、验收 2、版本专项单元 {len(data['units'])}、上版界面 12、工作簿 11、编辑与推进 9。共通过 {data['tests']} 个单元用例。详见 commands、units 及各测试脚本。"
    ]
    heads = re.findall('^## .+$',Path('docs/acceptance/TEMPLATE.md').read_text(),re.M)
    require(len(heads)==4,'template')
    md = f"""# V{VERSION} 四级验收

候选提交：{data['sha']}
完整回归：{link}{full['run']}
全量提交：{full['sha']}
本次验证：{link}{data['run']}
运行方式：{data['mode']}。各层集合有交叉。使用 Linux Chromium，未在原生 Windows 和 macOS 启动。

"""
    for title,n,detail in zip(heads,counts,details):
        md += f"""{title}
应测：{n} 实测：{n} 通过：{n} 失败：0 跳过：0 未验：0
结论：通过
证据：docs/acceptance/{path} 与 {link}{full['run']}

{detail}

"""
    for platform, digest in data['packages'].items():
        md += f'{platform} SHA-256 {digest}\n\n'
    report = Path('build/report')
    report.mkdir(parents=True,exist_ok=True)
    (report/path).write_text(json.dumps(data, ensure_ascii=False, indent=1)+'\n')
    (report/(tag+'.md')).write_text(md.rstrip()+'\n')
    print(md)
