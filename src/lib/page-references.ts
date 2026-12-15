import {MAX_MESSAGE_SOURCES} from './workspace-sources.ts';

const maxPages = 8;
const chineseUnits: Record<string, number> = {十: 10, 百: 100, 千: 1000};
const pageNumber = /-?\d+(?:\.\d+)?/.source;
const listSeparator = /,\s*(?:and\b)?|[、和及]|\band\b/i;
const rangeSeparator = /[至到–—~-]|\b(?:to|through)\b/i;
const separator = `(?:${listSeparator.source}|${rangeSeparator.source})`;
const englishPages = String.raw`${pageNumber}(?:\s*${separator}\s*(?:pages?\s+)?${pageNumber})*`;
const chineseRange = /[至到–—~-]\s*第?/.source;
const chinesePages = String.raw`${pageNumber}(?:\s*(?:[、,和及]|${chineseRange})\s*${pageNumber})*(?:\s*${chineseRange})?`;
const pageMention = new RegExp(String.raw`\bpages?\s+(${englishPages})|(?:第\s*)?(${chinesePages})\s*页`, 'gi');
const unfinishedRange = new RegExp(String.raw`^\s*(?:${rangeSeparator.source})\s*(?:pages?|第)?\s*(?=$|[?!.。！？,，;；])`, 'i');

export function requestedPages(question: string): number[] {
  const normalized = question.normalize('NFKC')
    .replace(/这一页/g, '这页')
    .replace(/[零〇一二两三四五六七八九十百千]+/g, token => {
      let total = 0, value = 0;
      for (const digit of token.replace(/两/g, '二').replace(/〇/g, '零')) {
        const unit = chineseUnits[digit];
        if (unit) {
          total += (value || 1) * unit;
          value = 0;
        } else {
          value = value * 10 + '零一二三四五六七八九'.indexOf(digit);
        }
      }
      return String(total + value);
    })
    .replace(/(\d)\s*页\s*([至到–—~-])\s*第?\s*(?=-?\d)/g, '$1$2');

  const pages = new Set<number>();
  for (const match of normalized.matchAll(pageMention)) {
    if (unfinishedRange.test(normalized.slice(match.index + match[0].length))) {
      throw Error('请输入有效的页码。');
    }
    const expression = (match[1] ?? match[2]).replace(/第|\bpages?\b/gi, '');
    for (const part of expression.split(listSeparator)) {
      const bounds = part.trim().split(rangeSeparator).map(Number);
      if (bounds.length > 2 || bounds.some(page => !Number.isSafeInteger(page) || page < 1)) {
        throw Error('请输入有效的页码。');
      }
      const [first, last = first] = bounds;
      if (last < first || last - first >= maxPages) throw Error('每次最多引用 8 页，请分次提问。');
      for (let page = first; page <= last; page++) pages.add(page);
      if (pages.size > maxPages) throw Error('每次最多引用 8 页。');
    }
  }
  return [...pages];
}

const englishDocumentOverview = /\b(?:(?:outline|summari[sz]e|tldr|key\s+takeaways|(?:summary|overview|outline|takeaways)\s+(?:of|for))\s+(?:(?:this|the|my)\s+)?(?:(?:whole|entire)\s+)?|(?:whole|entire)\s+)(?:document|handout|lecture|slide\s*deck|slides|paper|pdf|chapter)\b/i;

export function isOverview(question: string) {
  return /大纲|提纲|纲要|概览|通览|全文|整份|整篇|全书|整本|全课件|整套|知识框架|整体结构|核心脉络|主要(内容|讲了什么|观点)|(?:概括|总结|归纳|梳理|汇总|介绍|讲讲).{0,10}(?:课件|讲义|资料|文档|论文|ppt|pdf|章节|内容)|(?:课件|讲义|资料|文档|论文|ppt|pdf).{0,10}(?:概括|总结|归纳|梳理|讲了什么|讲了啥|说了什么|主要讲|核心观点|脉络|结构)/i.test(question)
    || /\b(?:outline|overview|tldr|key\s+takeaways)\b/i.test(question)
    || englishDocumentOverview.test(question);
}

export function planQuestionSources(
  question: string,
  currentPage: number,
  manualCount: number,
  hasHistory: boolean,
  pageQuestion: boolean,
  pageCount?: number,
  forceOverview = false,
): {pages: number[]; overview: boolean; error?: string} {
  let pages: number[];
  try {
    pages = requestedPages(question);
  } catch (error) {
    return {pages: [], overview: false, error: error instanceof Error ? error.message : String(error)};
  }
  const asksCurrent = /仅(?:看|读)?(?:本页|当前页|这一?页)|只(?:看|读)(?:本页|当前页|这一?页)|本页|当前页|这一?页|\b(?:current|this)\s+page\b/i.test(question);
  const namesDocument = /全文|整份|整篇|整本|全课件|整套|课件|讲义|资料|文档|论文|\bppt\b|\bpdf\b/i.test(question) || englishDocumentOverview.test(question);
  const explicitOverview = isOverview(question);
  const wholeDeckActive = forceOverview && (!pageCount || pageCount > 1);
  const overview = !pages.length && !asksCurrent && (
    wholeDeckActive || (explicitOverview && (!manualCount || namesDocument))
  );
  const attachFocusPage = wholeDeckActive && !explicitOverview && !manualCount;
  if (!pages.length && (!overview || attachFocusPage) && (asksCurrent || pageQuestion || attachFocusPage || (!manualCount && !hasHistory))) {
    pages = [currentPage];
  }
  const outside = pageCount ? pages.find(page => page > pageCount) : undefined;
  if (outside) return {pages: [], overview: false, error: `讲义共 ${pageCount} 页，找不到第 ${outside} 页。`};
  if (manualCount + pages.length > MAX_MESSAGE_SOURCES) {
    return {pages: [], overview: false, error: '本轮最多使用 12 项材料，请减少选区、图片或指定页。'};
  }
  return {pages, overview};
}
