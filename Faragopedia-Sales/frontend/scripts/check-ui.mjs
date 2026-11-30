#!/usr/bin/env node
// UI guardrail (roadmap 11, part D). Stops the pre-refresh styles creeping back.
//
// Rules, for every .ts/.tsx file under src/:
//   1. No `font-bold`. Use font-semibold (headings) or font-medium. Markdown
//      bold comes from prose/wiki-doc.css, not from class names.
//   2. No tiny arbitrary text sizes (`text-[8px]` to `text-[11px]`). Use text-xs.
//   3. Outside components/ui/, a raw <button> must carry `focus-ring` and must
//      not use rounded-xl/2xl/3xl. Prefer Button / IconButton; a raw button is
//      fine for rows, chips and cards that those don't fit.
//
// To allow a deliberate exception, put `ui-guard-ignore` in a comment on the
// line above (or the same line) and say why.
//
// Run: npm run check:ui   (CI runs it in the frontend-build job)

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = fileURLToPath(new URL('..', import.meta.url));
const srcDir = join(root, 'src');

const walk = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return walk(p);
    return /\.tsx?$/.test(name) ? [p] : [];
  });

const problems = [];

for (const file of walk(srcDir)) {
  const rel = relative(root, file).split(sep).join('/');
  const text = readFileSync(file, 'utf8');
  const lines = text.split('\n');
  const ignored = (line) =>
    lines[line].includes('ui-guard-ignore') || (line > 0 && lines[line - 1].includes('ui-guard-ignore'));
  const report = (line, msg) => {
    if (!ignored(line)) problems.push(`${rel}:${line + 1}  ${msg}`);
  };

  lines.forEach((l, i) => {
    if (/\bfont-bold\b/.test(l)) report(i, 'font-bold: use font-semibold or font-medium');
    if (/\btext-\[(8|9|10|11)(\.\d+)?px\]/.test(l)) report(i, 'tiny text size: use text-xs (12px) or larger');
  });

  if (!rel.endsWith('.tsx') || rel.startsWith('src/components/ui/')) continue;

  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const visit = (node) => {
    const opening = ts.isJsxElement(node) ? node.openingElement : ts.isJsxSelfClosingElement(node) ? node : null;
    if (opening && opening.tagName.getText(sf) === 'button') {
      const line = sf.getLineAndCharacterOfPosition(opening.getStart(sf)).line;
      const cls = opening.attributes.properties.find(
        (a) => ts.isJsxAttribute(a) && a.name.getText(sf) === 'className',
      );
      const clsText = cls ? cls.getText(sf) : '';
      if (!/\bfocus-ring\b/.test(clsText)) {
        report(line, 'raw <button> without focus-ring: use Button/IconButton, or add focus-ring');
      }
      if (/\brounded-(xl|2xl|3xl)\b/.test(clsText)) {
        report(line, 'raw <button> with rounded-xl/2xl: use rounded-control (or rounded-full for pills)');
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
}

if (problems.length) {
  console.error(`UI guard: ${problems.length} problem(s). See docs/decisions/0013-design-system-foundations.md.\n`);
  for (const p of problems) console.error('  ' + p);
  process.exit(1);
}
console.log('UI guard: OK');
