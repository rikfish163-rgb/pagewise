import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(new URL('..', import.meta.url).pathname);

function collectTsxFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectTsxFiles(full));
    } else if (entry.name.endsWith('.tsx')) {
      out.push(full);
    }
  }
  return out;
}

const FORBIDDEN_PRODUCT_COPY = [
  { label: 'practice-draft disclaimer', re: /不会自动发送/ },
  { label: 'inline quote jargon', re: /本次报价|积分报价|重新读取报价/ },
  { label: 'taxi-meter cap formula', re: /本次上限\s*[≤<=]|每次提问最多|深度整理每次最多使用/ },
  { label: 'engineering retry id jargon', re: /复用本次请求编号|重试不会重复计费/ },
  { label: 'cloud storage infra leak', re: /R2\s*缓存|R2\s*哈希|R2\s*cached|R2\s*cache\s*hit|0\s*算力秒下/ },
  { label: 'raw token/char limit spec leak', re: /每页最多\s*1800|合计\s*18000|\*\s*表示正文截断/ },
  { label: 'QA defensive guarantee copy', re: /严格无答案泄露|重复下载与排版均为\s*0|重复下载与查看均\s*0|重复下载\s*0\s*积分|本地净化模式绝不上传服务器/ },
  { label: 'sandbox trial disclaimer on clicks', re: /仅本次试玩，不写入|仅演示，不写入/ },
  { label: 'internal email transport disclaimer', re: /未发往外部邮箱|不会发往外部邮箱/ },
  { label: 'engineering concurrency jargon', re: /线程已在其他窗口/ },
  { label: 'ML internal weight jargon', re: /推荐权重|薄弱权重|已沉淀\s*\$\{.*?\}\s*次学习信号|重要度\s*\$\{/ },
  { label: 'zero-credit taxi-meter badge', re: /0\.000\s*站内积分|0\s*站内积分|回答已保存\s*·\s*本次扣/ },
  { label: 'pointless prefill toast', re: /已预填到页边输入框|按需编辑后发送/ },
  { label: 'per-answer telemetry receipt', re: /className="processing-receipt"|className="question-receipt"/ },
  { label: 'self-test draft lecture', re: /自测草稿|先作答，再讲解/ },
];

test('v5.6 product copy guard: zero engineering disclaimers, infra leaks, or taxi-meter copy in UI components', () => {
  const files = [
    ...collectTsxFiles(path.join(ROOT, 'components')),
    ...collectTsxFiles(path.join(ROOT, 'app')),
  ];
  assert.ok(files.length > 20, 'expected to scan UI tsx files');

  const violations = [];
  for (const file of files) {
    const rel = path.relative(ROOT, file);
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    for (let i = 0; i < lines.length; i += 1) {
      const trimmed = lines[i].trim();
      if (trimmed.startsWith('//') || trimmed.startsWith('*')) continue;
      for (const rule of FORBIDDEN_PRODUCT_COPY) {
        if (rule.re.test(lines[i])) {
          violations.push(`${rel}:${i + 1} [${rule.label}]: ${trimmed.slice(0, 120)}`);
        }
      }
    }
  }

  assert.deepEqual(
    violations,
    [],
    `Found forbidden engineering/disclaimer/billing copy in UI:\n${violations.join('\n')}`,
  );
});
