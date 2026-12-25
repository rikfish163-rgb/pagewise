import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(new URL('..', import.meta.url).pathname);

function walkFiles(relDirs, exts) {
  const results = [];
  for (const relDir of relDirs) {
    const absDir = path.join(ROOT, relDir);
    if (!fs.existsSync(absDir)) continue;
    const stack = [absDir];
    while (stack.length > 0) {
      const current = stack.pop();
      for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
        if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.next') continue;
        const full = path.join(current, entry.name);
        if (entry.isDirectory()) {
          stack.push(full);
        } else if (exts.some((ext) => entry.name.endsWith(ext))) {
          results.push(path.relative(ROOT, full).replace(/\\/g, '/'));
        }
      }
    }
  }
  return results.sort();
}

function stripCssComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, (match) => match.replace(/[^\n]/g, ' '));
}

function normalizeWs(str) {
  return str.replace(/\s+/g, ' ').trim();
}

/**
 * Brace-aware CSS rule extractor that descends into conditional at-rules
 * (@media, @supports, @container, @layer) and skips @keyframes/@property blocks.
 */
function parseCssRules(rawCss) {
  const css = stripCssComments(rawCss);
  const rules = [];

  function parseBlock(start, end) {
    let i = start;
    while (i < end) {
      while (i < end && /\s/.test(css[i])) i++;
      if (i >= end) break;

      const headerStart = i;
      let depthParen = 0;
      let inStr = null;
      while (i < end) {
        const ch = css[i];
        if (inStr) {
          if (ch === '\\') { i += 2; continue; }
          if (ch === inStr) inStr = null;
          i++;
          continue;
        }
        if (ch === '"' || ch === "'") { inStr = ch; i++; continue; }
        if (ch === '(') depthParen++;
        else if (ch === ')') depthParen = Math.max(0, depthParen - 1);
        else if (depthParen === 0 && (ch === '{' || ch === ';')) break;
        i++;
      }
      if (i >= end) break;
      const header = normalizeWs(css.slice(headerStart, i));
      if (css[i] === ';') {
        i++;
        continue;
      }

      // Find matching '}'
      const bodyStart = i + 1;
      let braceDepth = 1;
      i++;
      inStr = null;
      while (i < end && braceDepth > 0) {
        const ch = css[i];
        if (inStr) {
          if (ch === '\\') { i += 2; continue; }
          if (ch === inStr) inStr = null;
          i++;
          continue;
        }
        if (ch === '"' || ch === "'") { inStr = ch; i++; continue; }
        if (ch === '{') braceDepth++;
        else if (ch === '}') braceDepth--;
        i++;
      }
      const bodyEnd = i - 1;

      if (header.startsWith('@')) {
        if (/^@(?:media|supports|container|layer|document|scope)\b/i.test(header)) {
          parseBlock(bodyStart, bodyEnd);
        }
        // Skip @keyframes, @property, @font-face, etc.
        continue;
      }

      // Extract direct declarations (ignoring nested blocks like CSS nesting)
      const body = css.slice(bodyStart, bodyEnd);
      const lineOffset = css.slice(0, bodyStart).split('\n').length;
      const decls = [];
      let dStart = 0;
      let nested = 0;
      let str = null;
      let paren = 0;
      for (let k = 0; k <= body.length; k++) {
        const ch = body[k];
        if (str) {
          if (ch === '\\') { k++; continue; }
          if (ch === str) str = null;
          continue;
        }
        if (ch === '"' || ch === "'") { str = ch; continue; }
        if (ch === '(') paren++;
        else if (ch === ')') paren = Math.max(0, paren - 1);
        else if (ch === '{') {
          if (nested === 0) {
            // Recurse into CSS nested rule block later if needed
          }
          nested++;
        } else if (ch === '}') {
          nested = Math.max(0, nested - 1);
          if (nested === 0) dStart = k + 1;
        } else if (nested === 0 && paren === 0 && (ch === ';' || k === body.length)) {
          const piece = body.slice(dStart, k).trim();
          if (piece) {
            const colon = piece.indexOf(':');
            if (colon > 0) {
              const prop = piece.slice(0, colon).trim().toLowerCase();
              const value = normalizeWs(piece.slice(colon + 1));
              const line = lineOffset + body.slice(0, dStart).split('\n').length - 1;
              decls.push({ prop, value, line });
            }
          }
          dStart = k + 1;
        }
      }

      const selectors = header
        .split(/,(?![^()]*\))/)
        .map(normalizeWs)
        .filter(Boolean);
      rules.push({ selectors, header, declarations: decls });

      // Also descend into any CSS nesting blocks inside this rule
      if (body.includes('{')) {
        parseBlock(bodyStart, bodyEnd);
      }
    }
  }

  parseBlock(0, css.length);
  return rules;
}

const CSS_FILES = walkFiles(['app', 'components'], ['.css']);

test('v5 guard 1: literal backdrop-filter values are strictly tokenized in app/globals.css', () => {
  const violations = [];
  const tokenValueRe = /^var\(\s*--glass-[123]-filter(?:\s*,[^)]+)?\)$/;

  for (const file of CSS_FILES) {
    const raw = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const stripped = stripCssComments(raw);

    // @supports (... backdrop-filter ...) fallback only belongs in app/globals.css
    if (file !== 'app/globals.css') {
      const supportsMatches = stripped.matchAll(/@supports[^{]*backdrop-filter[^{]*\{/gi);
      for (const m of supportsMatches) {
        const line = stripped.slice(0, m.index).split('\n').length;
        violations.push(`${file}:${line} -> unexpected @supports backdrop-filter outside app/globals.css`);
      }
    }

    for (const rule of parseCssRules(raw)) {
      for (const decl of rule.declarations) {
        if (decl.prop !== 'backdrop-filter' && decl.prop !== '-webkit-backdrop-filter') continue;
        if (!tokenValueRe.test(decl.value)) {
          violations.push(`${file}:${decl.line} -> ${decl.prop}: ${decl.value} (must use var(--glass-1|2|3-filter))`);
        }
      }
    }
  }

  assert.deepEqual(
    violations,
    [],
    `Literal backdrop-filter violations found:\n${violations.join('\n')}`,
  );
});

test('v5 guard 2: infinite animations are strictly restricted to the 8-item Luminous Atelier whitelist', () => {
  const INFINITE_WHITELIST = new Set([
    'lumen-breathe',
    'pw-light-rail',
    'landing-haze-drift',
    'ng-beacon',
    'focus-orb-breathe',
    'pw-spin',
    'auth-spin',
    'pw-leaf-breeze',
  ]);

  const ANIM_KEYWORDS = new Set([
    'infinite', 'linear', 'ease', 'ease-in', 'ease-out', 'ease-in-out', 'step-start', 'step-end',
    'normal', 'reverse', 'alternate', 'alternate-reverse',
    'none', 'forwards', 'backwards', 'both',
    'running', 'paused', 'initial', 'inherit', 'unset', 'revert',
  ]);

  function extractKeyframeName(layer) {
    // Strip function calls like cubic-bezier(...), steps(...), var(...)
    const cleaned = layer.replace(/[a-z-]+\([^)]*\)/gi, ' ');
    const tokens = cleaned.split(/\s+/).map((t) => t.trim()).filter(Boolean);
    for (const tok of tokens) {
      if (ANIM_KEYWORDS.has(tok.toLowerCase())) continue;
      if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:ms|s)?$/i.test(tok)) continue;
      return tok;
    }
    return null;
  }

  const violations = [];
  for (const file of CSS_FILES) {
    const raw = fs.readFileSync(path.join(ROOT, file), 'utf8');
    for (const rule of parseCssRules(raw)) {
      const animNameDecl = rule.declarations.find((d) => d.prop === 'animation-name');
      for (const decl of rule.declarations) {
        if (decl.prop === 'animation' && /\binfinite\b/i.test(decl.value)) {
          const layers = decl.value.split(/,(?![^()]*\))/);
          for (const layer of layers) {
            if (!/\binfinite\b/i.test(layer)) continue;
            const name = extractKeyframeName(layer);
            if (!name || !INFINITE_WHITELIST.has(name)) {
              violations.push(`${file}:${decl.line} -> disallowed infinite animation "${name ?? layer.trim()}" in ${rule.header}`);
            } else if (name === 'pw-leaf-breeze' && !rule.header.includes('data-background-motion="on"')) {
              violations.push(`${file}:${decl.line} -> pw-leaf-breeze must be gated under data-background-motion="on"`);
            }
          }
        } else if (decl.prop === 'animation-iteration-count' && /\binfinite\b/i.test(decl.value)) {
          const names = (animNameDecl?.value ?? '').split(',').map((s) => s.trim()).filter(Boolean);
          if (names.length === 0 || names.some((n) => !INFINITE_WHITELIST.has(n))) {
            violations.push(`${file}:${decl.line} -> disallowed infinite animation-iteration-count (${names.join(', ') || 'unknown'})`);
          }
        }
      }
    }
  }

  assert.deepEqual(
    violations,
    [],
    `Disallowed infinite animation violations:\n${violations.join('\n')}`,
  );
});

test('v5 guard 3: reader-page paper red line forbids filter/backdrop-filter/mix-blend-mode outside exact whitelist', () => {
  const READER_SURFACE_RE = /(?:\.reader-page\b|\.reader-hl-[\w-]+|\.reader-highlights-layer\b|\.reader-pdf\b|\.reader-thumb-preview\b|\.textLayer\b|\.slideLayer\b|\.reader-highlight\b)/;
  const PROTECTED_PROPS = new Set(['filter', 'backdrop-filter', '-webkit-backdrop-filter', 'mix-blend-mode']);

  function isWhitelisted(selector, prop, value) {
    if (selector === '.reader-hl-rect' && prop === 'mix-blend-mode' && value === 'multiply') return true;
    if (
      selector === '.document-reader[data-paper="inverted"] .reader-hl-rect'
      && prop === 'mix-blend-mode'
      && value === 'screen'
    ) return true;
    if (
      selector === '.document-reader[data-paper] :is(.reader-pdf, .reader-thumb-preview) > canvas'
      && prop === 'filter'
    ) return true;
    // Underline/squiggly/strike reset inherited multiply back to normal (no blending)
    if (
      /^\.reader-hl-rect\[data-pen="(?:underline|squiggly|strike)"\]$/.test(selector)
      && prop === 'mix-blend-mode'
      && value === 'normal'
    ) return true;
    return false;
  }

  const violations = [];
  for (const file of CSS_FILES) {
    const raw = fs.readFileSync(path.join(ROOT, file), 'utf8');
    for (const rule of parseCssRules(raw)) {
      const targetSelectors = rule.selectors.filter((s) => READER_SURFACE_RE.test(s));
      if (targetSelectors.length === 0) continue;
      for (const decl of rule.declarations) {
        if (!PROTECTED_PROPS.has(decl.prop)) continue;
        for (const sel of targetSelectors) {
          if (!isWhitelisted(sel, decl.prop, decl.value)) {
            violations.push(`${file}:${decl.line} -> ${sel} { ${decl.prop}: ${decl.value} }`);
          }
        }
      }
    }
  }

  assert.deepEqual(
    violations,
    [],
    `Reader paper red-line violations found:\n${violations.join('\n')}`,
  );
});

test('v5 guard 4: stroke/border/outline declarations must use --lumen-*-ink, never non-ink --lumen-*', () => {
  const LINE_PROPS = new Set([
    'stroke',
    'border',
    'border-color',
    'border-top',
    'border-right',
    'border-bottom',
    'border-left',
    'border-inline',
    'border-block',
    'border-inline-start',
    'border-inline-end',
    'border-block-start',
    'border-block-end',
    'border-top-color',
    'border-right-color',
    'border-bottom-color',
    'border-left-color',
    'outline',
    'outline-color',
  ]);
  const NON_INK_LUMEN_RE = /var\(\s*--lumen-(?:warm|cool|aurora|moon)\s*(?:,|\))/;

  const violations = [];
  for (const file of CSS_FILES) {
    const raw = fs.readFileSync(path.join(ROOT, file), 'utf8');
    for (const rule of parseCssRules(raw)) {
      for (const decl of rule.declarations) {
        if (!LINE_PROPS.has(decl.prop)) continue;
        if (NON_INK_LUMEN_RE.test(decl.value)) {
          violations.push(`${file}:${decl.line} -> ${decl.prop}: ${decl.value} (use --lumen-*-ink)`);
        }
      }
    }
  }

  assert.deepEqual(
    violations,
    [],
    `Non-ink lumen token used on stroke/border/outline:\n${violations.join('\n')}`,
  );
});

test('v5 guard 5: all 5 focus anti-AFK telemetry class names remain present in components TSX', () => {
  const REQUIRED_CLASSES = [
    'nb-editor',
    'nl-split-editor',
    'composer',
    'reader-scroll',
    'hl-inspector',
  ];
  const tsxFiles = walkFiles(['components'], ['.tsx']).filter((f) => f !== 'components/FocusModeCapsule.tsx');
  const contents = tsxFiles.map((f) => ({ file: f, text: fs.readFileSync(path.join(ROOT, f), 'utf8') }));

  const missing = [];
  for (const cls of REQUIRED_CLASSES) {
    const found = contents.some(({ text }) => text.includes(cls));
    if (!found) missing.push(cls);
  }

  assert.deepEqual(
    missing,
    [],
    `Missing focus telemetry class name(s) in components/**/*.tsx: ${missing.join(', ')}`,
  );
});

test('v5 guard 6: --masthead-h assignments are strictly centralized in components/workspace-nav.css', () => {
  const violations = [];
  for (const file of CSS_FILES) {
    if (file === 'components/workspace-nav.css') continue;
    const raw = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const stripped = stripCssComments(raw);
    for (const m of stripped.matchAll(/--masthead-h\s*:/g)) {
      const line = stripped.slice(0, m.index).split('\n').length;
      violations.push(`${file}:${line} -> --masthead-h assignment must live in components/workspace-nav.css`);
    }
  }

  assert.deepEqual(
    violations,
    [],
    `--masthead-h assignment(s) found outside components/workspace-nav.css:\n${violations.join('\n')}`,
  );
});
