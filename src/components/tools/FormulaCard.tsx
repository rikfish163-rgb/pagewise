'use client';

export type FormulaSamplePoint = {
  point?: Record<string, number>;
  left?: number;
  right?: number;
  diff?: number;
  passed?: boolean;
  f_max?: number;
  f_s?: number;
  aliasing?: boolean;
  boundary?: boolean;
};

export type MatrixCounterexample = {
  reason: string;
  message: string;
  counterexample: {
    assignments: Record<string, number[][]>;
    left: number[][];
    right: number[][];
  };
};

export type FormulaResult = {
  verdict: string;
  verified?: boolean;
  scope?: string;
  domainNote?: string;
  matrixWarning?: MatrixCounterexample;
  tested?: number;
  skipped?: number;
  cases?: { n: number; x: number }[];
  method?: string;
  variables?: string[];
  counterexample?: { point: Record<string, number>; left: number; right: number };
  sampling?: FormulaSamplePoint[];
  issues?: string[];
};

function formatMatrix(m: number[][]): string {
  return '[' + m.map((row) => '[' + row.join(', ') + ']').join(', ') + ']';
}

export function FormulaCard({ result, en }: { result: FormulaResult; en: boolean }) {
  const sample = result.counterexample;
  const format = (n: number) => Number(n.toPrecision(10)).toString();
  const labels = en ? ['Variables', 'Left side', 'Right side', 'Difference'] : ['变量取值', '左式结果', '右式结果', '差值'];
  const scalarSamples = (result.sampling ?? []).filter(
    (item): item is Required<Pick<FormulaSamplePoint, 'point' | 'left' | 'right'>> & FormulaSamplePoint =>
      !!item && typeof item === 'object' && typeof item.left === 'number' && typeof item.right === 'number' && !!item.point,
  );
  const nyquistSamples = (result.sampling ?? []).filter(
    (item): item is Required<Pick<FormulaSamplePoint, 'f_max' | 'f_s' | 'aliasing'>> & FormulaSamplePoint =>
      !!item && typeof item === 'object' && typeof item.f_s === 'number' && typeof item.f_max === 'number',
  );
  const verdictLabel =
    result.verdict === 'passed'
      ? en ? 'Checks out (real scalar scope)' : '验算通过（实数标量范围）'
      : result.verdict === 'conditional'
        ? en ? 'Scalar only · Fails for matrices (AB ≠ BA)' : '仅标量成立，矩阵不成立'
        : result.verdict === 'counterexample'
          ? en ? 'Counterexample found' : '发现反例'
          : en ? 'Inconclusive' : '无法确定';
  const domainNote = en
    ? 'Checked with real scalar sampling only; for matrices or operators, multiplication is generally non-commutative (AB ≠ BA).'
    : (result.domainNote || '仅按实数标量数值抽样；若符号代表矩阵或算符，乘法一般不满足交换律 (AB ≠ BA)。');
  const record = (result.sampling ?? []).map((row, i) => {
    const fields = Object.entries(row).map(([key, value]) => key === 'point'
      ? Object.entries(row.point!).map(([name, n]) => name + '=' + n).join(', ')
      : key + '=' + value);
    return (i + 1) + '. ' + fields.join(' · ');
  });
  return (
    <article className="formula-card" aria-live="polite">
      <header>
        <strong className="formula-verdict" data-verdict={result.verdict}>
          {verdictLabel}
        </strong>
        {result.tested !== undefined && <small>
          {en ? 'Checked / skipped' : '已检样本 / 跳过'} · {result.tested} / {result.skipped}
        </small>}
      </header>
      {result.tested !== undefined && (
        <p className="formula-scope-note">{domainNote}</p>
      )}
      {result.matrixWarning && (
        <div className="formula-matrix-warning" role="alert">
          <strong>
            {en
              ? 'Non-commutative matrix counterexample (AB ≠ BA)'
              : '矩阵乘法不满足交换律反例 (AB ≠ BA)'}
          </strong>
          <small>
            {Object.entries(result.matrixWarning.counterexample.assignments)
              .map(([name, mat]) => `${name} = ${formatMatrix(mat)}`)
              .join(' · ')}
          </small>
          <small>
            {en ? 'LHS' : '左式'} = {formatMatrix(result.matrixWarning.counterexample.left)} ≠{' '}
            {en ? 'RHS' : '右式'} = {formatMatrix(result.matrixWarning.counterexample.right)}
          </small>
        </div>
      )}
      <div className="formula-symbols">
        {en ? 'Variables' : '涉及变量'}
        {result.variables?.length ? result.variables.map(name => <code key={name}>{name}</code>)
          : <small>{en ? 'No variables' : '无变量'}</small>}
      </div>
      {sample && (
        <dl>
          {[
            Object.entries(sample.point).map(([name,value]) => name + ' = ' + format(value)).join(' · ') || '—',
            format(sample.left), format(sample.right), format(sample.left - sample.right),
          ].map((value,i) => <div key={labels[i]}><dt>{labels[i]}</dt><dd>{value}</dd></div>)}
        </dl>
      )}
      {scalarSamples.length > 0 && (
        <div className="formula-samples-wrap">
          <table className="formula-samples">
            <thead>
              <tr>
                <th>{en ? 'Sample inputs' : '抽样取值'}</th>
                <th>{en ? 'LHS' : '左式'}</th>
                <th>{en ? 'RHS' : '右式'}</th>
                <th>{en ? 'Diff' : '差值'}</th>
              </tr>
            </thead>
            <tbody>
              {scalarSamples.map((row, idx) => (
                <tr key={idx}>
                  <td>{Object.entries(row.point).map(([k, v]) => `${k}=${format(v)}`).join(', ') || '—'}</td>
                  <td>{format(row.left)}</td>
                  <td>{format(row.right)}</td>
                  <td>{format(row.diff ?? (row.left - row.right))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {nyquistSamples.length > 0 && (
        <div className="formula-samples-wrap">
          <table className="formula-samples">
            <thead>
              <tr>
                <th>f_max</th>
                <th>f_s</th>
                <th>{en ? 'Status' : '采样状态'}</th>
              </tr>
            </thead>
            <tbody>
              {nyquistSamples.map((row, idx) => (
                <tr key={idx}>
                  <td>{format(row.f_max)}</td>
                  <td>{format(row.f_s)}</td>
                  <td>
                    {row.aliasing
                      ? (en ? 'Aliasing' : '发生混叠')
                      : row.boundary
                        ? (en ? 'Nyquist boundary' : '奈奎斯特边界')
                        : (en ? 'No aliasing' : '无混叠')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {result.issues?.map(issue => <p key={issue}>{issue}</p>)}
      <details>
        <summary>{en ? 'Show full check details' : '查看详细验算记录'}</summary>
        <pre>{[
          verdictLabel, result.method, result.scope, result.tested !== undefined && domainNote,
          ...(result.cases ?? []).map(({ n, x }) => `n=${n} · x=${x}`),
          result.tested !== undefined && (en ? 'Checked / skipped' : '已检样本 / 跳过') + ' · ' + result.tested + ' / ' + result.skipped,
          ...record, ...(result.issues ?? []),
        ].filter(Boolean).join('\n')}</pre>
      </details>
    </article>
  );
}
