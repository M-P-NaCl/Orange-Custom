import type { Reporter, TestCase, TestResult, FullResult, TestError } from '@playwright/test/reporter';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { basename } from 'node:path';
export default class TimingReporter implements Reporter {
  private tests: { title: string; file: string; group: string; profile: string; seconds: number; status: string; retry: number; worker: number }[] = [];
  private errors: string[] = [];
  onTestEnd(test: TestCase, result: TestResult) {
    this.tests.push({ title: test.title, file: test.location.file, group: basename(test.location.file, '.spec.ts'), profile: test.parent.project()?.name ?? '', seconds: result.duration / 1000, status: result.status, retry: result.retry, worker: result.workerIndex });
  }
  onError(error: TestError) { this.errors.push(error.message ?? String(error)); }
  onEnd(result: FullResult) {
    const path = process.env.FORGE_VERIFY_REPORT ?? '.cache/verify/e2e.json';
    mkdirSync(dirname(path), { recursive: true });
    const groups: Record<string, { seconds: number; count: number }> = {};
    for (const test of this.tests) {
      const group = groups[test.group] ??= { seconds: 0, count: 0 };
      group.seconds += test.seconds; group.count++;
    }
    const slowest = [...this.tests].sort((a,b) => b.seconds - a.seconds).slice(0, 10);
    writeFileSync(path, JSON.stringify({ status: result.status, seconds: result.duration / 1000, groups, tests: this.tests, errors: this.errors, slowest, overBudget: Object.entries(groups).filter(([,g]) => g.seconds > 20).map(([name]) => name) }, null, 2));
    for (const [name, group] of Object.entries(groups)) if (group.seconds > 20) console.log(`Timing budget: ${name} ${group.seconds.toFixed(1)}s > 20s; split preparation or responsibilities, do not skip coverage.`);
    for (const test of slowest.filter(t => t.seconds > 10)) console.log(`Slow test: ${test.title} ${test.seconds.toFixed(1)}s; record the required business wait.`);
  }
}
