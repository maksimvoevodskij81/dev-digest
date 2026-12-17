import { describe, it, expect } from 'vitest';
import { FindingAttribution } from '@devdigest/shared/contracts/multi-agent.js';
import { RunRequest } from '@devdigest/shared';

const attribution = {
  finding_id: 'f1',
  review_id: 'r1',
  run_id: 'run1',
  agent_id: null,
  agent_name: null,
  source: 'local',
};

describe('multi-agent contract', () => {
  it('parses an attribution whose agent was deleted (agent_id null)', () => {
    // Expected: null agent_id/agent_name are valid (AC-40).
    expect(FindingAttribution.safeParse(attribution).success).toBe(true);
  });

  it('rejects an attribution without run_id', () => {
    // Expected: run_id is required.
    const { run_id: _omit, ...rest } = attribution;
    expect(FindingAttribution.safeParse(rest).success).toBe(false);
  });

  it('RunRequest accepts agentId, all and agent_ids', () => {
    // Expected: the new agent_ids field is additive; old shapes still pass.
    expect(RunRequest.safeParse({ agentId: 'x' }).success).toBe(true);
    expect(RunRequest.safeParse({ all: true }).success).toBe(true);
    expect(RunRequest.safeParse({ agent_ids: ['a'] }).success).toBe(true);
  });
});
