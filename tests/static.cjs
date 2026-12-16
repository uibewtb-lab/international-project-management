const fs = require('fs'),
  acorn = require('acorn'),
  scope = require('eslint-scope');
for (const name of fs.readdirSync('dist').filter((x) => x.endsWith('mjs'))) {
  const ast = acorn.parse(fs.readFileSync('dist/' + name, 'utf8'), {
    sourceType: 'module',
    ecmaVersion: 'latest',
    ranges: true,
    locations: true
  });
  const sm = scope.analyze(ast, { sourceType: 'module', ecmaVersion: 2024 });
  const missing = [
    ...new Set(
      sm.globalScope.through
        .map((r) => r.identifier.name)
        .filter(
          (n) =>
            !(n in globalThis) &&
            ![
              'window',
              'document',
              'location',
              'localStorage',
              'FileReader',
              'DOMParser',
              'XMLSerializer',
              'getComputedStyle',
              'requestAnimationFrame',
              'CSS',
              'HTMLInputElement',
              'cancelAnimationFrame',
              'Element',
              'history'
            ].includes(n)
        )
    )
  ];
  const unused = sm.scopes[1].variables
    .filter(
      (v) => !v.references.some((r) => r.isRead()) && !v.defs.some((d) => d.parent?.type === 'ExportNamedDeclaration')
    )
    .map((v) => v.name)
    .filter(
      (n) =>
        !new RegExp('export (const |function |async function )' + n + '\\b').test(
          fs.readFileSync('dist/' + name, 'utf8')
        )
    );
  if (missing.length || unused.length)
    throw Error(name + ' missing: ' + missing.join(',') + ' unused: ' + unused.join(','));
}
console.log('Module name checks passed');
