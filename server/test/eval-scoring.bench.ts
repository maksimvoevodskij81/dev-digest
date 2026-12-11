// NF-1: scoring 100 executions x 20 findings each must finish in <= 50 ms (local machine).
// Lives in a bench file, outside `verify:l06`, because wall-clock limits are machine dependent.
import { bench, describe, expect } from 'vitest';
import { aggregateRun, scoreExecution } from '../src/modules/eval/scoring.js';

const expected = {
  strict: false,
  expectations: Array.from({ length: 5 }, (_, i) => ({
    id: `e${i}`,
    kind: i < 4 ? ('must_find' as const) : ('must_not_flag' as const),
    file: `src/f${i}.ts`,
    start_line: i * 10 + 1,
    end_line: i * 10 + 5,
    severity: null,
    category: null,
    note: null,
  })),
};

const findings = Array.from({ length: 20 }, (_, i) => ({
  file: `src/f${i % 6}.ts`,
  start_line: i * 3 + 1,
  end_line: i * 3 + 4,
  severity: 'medium',
  category: 'bug',
  title: `t${i}`,
}));

function scoreAll() {
  const executions = Array.from({ length: 100 }, (_, i) => ({
    case_id: `c${i % 25}`,
    score: scoreExecution({ expected, findings, dropped: 2 }),
    cost_usd: 0.01,
  }));
  return aggregateRun(executions);
}

describe('eval scoring NF-1', () => {
  bench('100 executions x 20 findings', () => {
    scoreAll();
  });

  bench('one pass stays within 50 ms', () => {
    const t0 = performance.now();
    scoreAll();
    expect(performance.now() - t0).toBeLessThanOrEqual(50);
  });
});
