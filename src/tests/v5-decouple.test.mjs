import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { registerHooks } from 'node:module';
import { register } from 'tsx/esm/api';
import ts from 'typescript';

const SRC_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE_EXTENSIONS = ['.ts', '.tsx', '.mts', '.mjs', '.js', '.jsx'];

function extractModuleSpecifiers(filePath) {
  const text = readFileSync(filePath, 'utf8');
  const kind = filePath.endsWith('.tsx') || filePath.endsWith('.jsx')
    ? ts.ScriptKind.TSX
    : ts.ScriptKind.TS;
  const sourceFile = ts.createSourceFile(filePath, text, ts.ScriptTarget.Latest, true, kind);
  const specifiers = [];

  function visit(node) {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      specifiers.push(node.moduleSpecifier.text);
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      specifiers.push(node.moduleSpecifier.text);
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length > 0 &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      specifiers.push(node.arguments[0].text);
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return specifiers;
}

function resolveLocalImport(fromFile, specifier) {
  let candidateBase;
  if (specifier.startsWith('.')) {
    candidateBase = resolve(dirname(fromFile), specifier);
  } else if (specifier.startsWith('@/')) {
    candidateBase = resolve(SRC_ROOT, specifier.slice(2));
  } else {
    return null;
  }

  if (existsSync(candidateBase) && statSync(candidateBase).isFile()) {
    return candidateBase;
  }
  for (const ext of SOURCE_EXTENSIONS) {
    const withExt = candidateBase + ext;
    if (existsSync(withExt) && statSync(withExt).isFile()) return withExt;
  }
  for (const ext of SOURCE_EXTENSIONS) {
    const indexFile = join(candidateBase, 'index' + ext);
    if (existsSync(indexFile) && statSync(indexFile).isFile()) return indexFile;
  }
  return null;
}

function collectTransitiveImports(entryRelPath) {
  const visitedFiles = new Set();
  const externalSpecifiers = new Set();
  const queue = [resolve(SRC_ROOT, entryRelPath)];

  while (queue.length > 0) {
    const current = queue.shift();
    if (visitedFiles.has(current)) continue;
    visitedFiles.add(current);

    for (const specifier of extractModuleSpecifiers(current)) {
      if (specifier.endsWith('.css')) continue;
      if (specifier.startsWith('.') || specifier.startsWith('@/')) {
        const target = resolveLocalImport(current, specifier);
        if (target && target.startsWith(SRC_ROOT) && !visitedFiles.has(target)) {
          queue.push(target);
        }
      } else {
        externalSpecifiers.add(specifier);
      }
    }
  }

  return { visitedFiles, externalSpecifiers };
}

test('FormulaOcrTool and FormulaCard transitive import chains do not pull pdf-lib', () => {
  for (const entry of ['components/tools/FormulaOcrTool.tsx', 'components/tools/FormulaCard.tsx']) {
    const { visitedFiles, externalSpecifiers } = collectTransitiveImports(entry);
    assert.ok(visitedFiles.size > 0, `${entry} should resolve at least itself`);
    for (const specifier of externalSpecifiers) {
      assert.ok(
        specifier !== 'pdf-lib' && !specifier.startsWith('pdf-lib/'),
        `${entry} must not transitively import pdf-lib (found ${specifier})`,
      );
    }
  }

  const blobDownloadSpecifiers = extractModuleSpecifiers(resolve(SRC_ROOT, 'lib/blob-download.ts'));
  assert.deepEqual(blobDownloadSpecifiers, [], 'lib/blob-download.ts must stay dependency-free');
});

test('AcademicMcpPanel keeps exporting FormulaCard, AcademicMcpPanel, and syncVault', async (t) => {
  const cssHook = registerHooks({
    resolve(specifier, context, next) {
      if (specifier.endsWith('.css')) return { url: 'data:text/javascript,export {};', shortCircuit: true };
      return next(specifier, context);
    },
  });
  t.after(() => cssHook.deregister());
  const unregister = register();
  t.after(unregister);

  const panelMod = await import('../components/AcademicMcpPanel.tsx');
  const cardMod = await import('../components/tools/FormulaCard.tsx');

  assert.equal(typeof panelMod.FormulaCard, 'function');
  assert.equal(typeof panelMod.AcademicMcpPanel, 'function');
  assert.equal(typeof panelMod.syncVault, 'function');
  assert.equal(panelMod.FormulaCard, cardMod.FormulaCard);
});

test('Workspace.tsx removes brittle button:last-child click hack and uses ReaderHandle + MarginPanel', () => {
  const workspaceSrc = readFileSync(resolve(SRC_ROOT, 'components/Workspace.tsx'), 'utf8');
  const marginPanelSrc = readFileSync(resolve(SRC_ROOT, 'components/MarginPanel.tsx'), 'utf8');
  const readerSrc = readFileSync(resolve(SRC_ROOT, 'components/Reader.tsx'), 'utf8');

  assert.doesNotMatch(workspaceSrc, /button:last-child/);
  assert.match(workspaceSrc, /startAreaSelect\(\)/);
  assert.match(workspaceSrc, /className=\{`reader-hint /);
  assert.match(marginPanelSrc, /className=\{`composer /);
  assert.match(marginPanelSrc, /className="thread-strip"/);
  assert.match(marginPanelSrc, /className="composer-quick-chips"/);
  assert.match(readerSrc, /export type ReaderHandle/);
});
