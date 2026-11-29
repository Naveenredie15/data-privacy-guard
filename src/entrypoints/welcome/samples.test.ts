import { describe, expect, it } from 'vitest';
import { expectedOutput, SAMPLES } from './samples';

describe('try-it samples', () => {
  it.each(SAMPLES.map((s) => [s.id, s] as const))(
    '%s: shown output matches what the code does',
    (_id, s) => {
      const { findings, masked } = expectedOutput(s);
      expect(findings.filter((f) => f.source === 'rule').map((f) => f.type)).toEqual(s.ruleTypes);
      // Every expected AI item is really in the text and becomes a finding.
      expect(findings.filter((f) => f.source !== 'rule')).toHaveLength(s.ai.length);
      for (const f of findings) expect(masked).not.toContain(f.value);
    },
  );
});
