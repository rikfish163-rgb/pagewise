import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const PORT = Number(process.env.PORT || 8080);
const COMPILER_SECRET = (process.env.LATEX_COMPILER_SECRET || '').trim();
const REQUIRE_AUTH = process.env.REQUIRE_AUTH === '1' || process.env.REQUIRE_AUTH === 'true';
const MAX_BODY_BYTES = 350 * 1024; // 350 KB max .tex JSON payload
const COMPILE_TIMEOUT_MS = 20_000;
const MAX_CONCURRENT = Math.max(1, Number(process.env.MAX_CONCURRENT || 2));
const MAX_QUEUE = 8;

function isAuthorized(req) {
  if (!COMPILER_SECRET) {
    return !REQUIRE_AUTH;
  }
  const auth = req.headers.authorization || '';
  if (!auth.startsWith('Bearer ')) return false;
  const provided = Buffer.from(auth.slice(7).trim(), 'utf8');
  const expected = Buffer.from(COMPILER_SECRET, 'utf8');
  if (provided.length !== expected.length) return false;
  return crypto.timingSafeEqual(provided, expected);
}

const FORBIDDEN_TEX_PRIMITIVES =
  /\\(?:write18|immediate|openin|openout|read|closein|closeout|input|include|catcode|directlua|luaexec|shellescape|pdfliteral)\b/i;

let activeJobs = 0;
const waitQueue = [];

function acquireSlot() {
  if (activeJobs < MAX_CONCURRENT) {
    activeJobs += 1;
    return Promise.resolve();
  }
  if (waitQueue.length >= MAX_QUEUE) {
    return Promise.reject(Object.assign(new Error('Compiler queue busy'), { statusCode: 503 }));
  }
  return new Promise((resolve) => {
    waitQueue.push(() => {
      activeJobs += 1;
      resolve();
    });
  });
}

function releaseSlot() {
  activeJobs = Math.max(0, activeJobs - 1);
  const next = waitQueue.shift();
  if (next) next();
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        req.destroy();
        reject(Object.assign(new Error('LaTeX source exceeds 350 KB limit'), { statusCode: 413 }));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(JSON.parse(text));
      } catch {
        reject(Object.assign(new Error('Invalid JSON payload'), { statusCode: 400 }));
      }
    });
    req.on('error', (err) => reject(err));
  });
}

function runXelatexPass(workDir) {
  return new Promise((resolve, reject) => {
    const proc = spawn(
      'xelatex',
      [
        '-no-shell-escape',
        '-interaction=nonstopmode',
        '-halt-on-error',
        '-file-line-error',
        '-output-directory',
        workDir,
        'main.tex',
      ],
      {
        cwd: workDir,
        detached: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: {
          PATH: process.env.PATH || '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
          HOME: process.env.HOME || '/home/latex',
          TEXMFCNF: process.env.TEXMFCNF || '/app/texmf:',
          LANG: 'C.UTF-8',
          LC_ALL: 'C.UTF-8',
        },
      },
    );

    let stdout = '';
    let stderr = '';
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      try {
        process.kill(-proc.pid, 'SIGKILL');
      } catch {
        proc.kill('SIGKILL');
      }
    }, COMPILE_TIMEOUT_MS);

    proc.stdout.on('data', (d) => {
      if (stdout.length < 32_000) stdout += d.toString('utf8');
    });
    proc.stderr.on('data', (d) => {
      if (stderr.length < 16_000) stderr += d.toString('utf8');
    });
    proc.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    proc.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr, timedOut });
    });
  });
}

function extractLatexError(stdout, stderr) {
  const lines = `${stdout}\n${stderr}`
    .split('\n')
    .filter((l) => /^!|^main\.tex:\d+:|Emergency stop|Fatal error/i.test(l.trim()))
    .slice(0, 6);
  return lines.join(' | ').slice(0, 500) || 'XeLaTeX compilation failed';
}

async function compileTex(tex, requestedPasses) {
  const startedAt = Date.now();
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pw-tex-'));
  try {
    await fs.writeFile(path.join(workDir, 'main.tex'), tex, 'utf8');
    const maxPasses = requestedPasses === 1 ? 1 : 2;
    let passes = 0;

    for (let i = 0; i < maxPasses; i++) {
      passes += 1;
      const result = await runXelatexPass(workDir);
      if (result.timedOut) {
        throw Object.assign(new Error('XeLaTeX compile timed out'), { statusCode: 504 });
      }
      if (result.code !== 0) {
        throw Object.assign(new Error(extractLatexError(result.stdout, result.stderr)), { statusCode: 422 });
      }
      // Stop after 1 pass if no cross-reference / LastPage rerun is needed
      if (i === 0 && maxPasses > 1) {
        const logText = await fs.readFile(path.join(workDir, 'main.log'), 'utf8').catch(() => result.stdout);
        const needsRerun =
          /Rerun to get|Label\(s\) may have changed|LastPage|remember picture/i.test(logText)
          || /\\pageref\{LastPage\}|\\begin\{tikzpicture\}\[remember picture/.test(tex);
        if (!needsRerun) break;
      }
    }

    const pdfBytes = await fs.readFile(path.join(workDir, 'main.pdf'));
    if (pdfBytes.length < 32 || pdfBytes.subarray(0, 5).toString('ascii') !== '%PDF-') {
      throw Object.assign(new Error('Compiled output is not a valid PDF'), { statusCode: 500 });
    }
    return { pdfBytes, passes, durationMs: Date.now() - startedAt };
  } finally {
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://localhost');

  if (req.method === 'GET' && (url.pathname === '/health' || url.pathname === '/')) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, engine: 'xelatex', activeJobs, queuedJobs: waitQueue.length }));
    return;
  }

  if (req.method === 'POST' && url.pathname === '/compile') {
    if (!isAuthorized(req)) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unauthorized' }));
      return;
    }
    let acquired = false;
    try {
      const body = await readJsonBody(req);
      const tex = typeof body?.tex === 'string' ? body.tex : '';
      if (!tex.trim() || !tex.includes('\\begin{document}') || !tex.includes('\\end{document}')) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Missing complete LaTeX document body' }));
        return;
      }
      if (FORBIDDEN_TEX_PRIMITIVES.test(tex)) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Forbidden TeX primitive rejected by sandbox' }));
        return;
      }

      await acquireSlot();
      acquired = true;

      const requestedPasses = body?.passes === 1 ? 1 : 2;
      const { pdfBytes, passes, durationMs } = await compileTex(tex, requestedPasses);
      res.writeHead(200, {
        'Content-Type': 'application/pdf',
        'Content-Length': String(pdfBytes.length),
        'X-Latex-Engine': 'xelatex',
        'X-Compile-Passes': String(passes),
        'X-Compile-Ms': String(durationMs),
        'Cache-Control': 'no-store',
      });
      res.end(pdfBytes);
    } catch (err) {
      const status = typeof err?.statusCode === 'number' ? err.statusCode : 500;
      const message = err instanceof Error ? err.message : 'LaTeX compilation failed';
      if (!res.headersSent) {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: message }));
      }
    } finally {
      if (acquired) releaseSlot();
    }
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'Not found' }));
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Pagewise XeLaTeX compiler container listening on :${PORT}`);
});
