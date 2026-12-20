import { describe, it, expect } from 'vitest';
import {
  DEFAULT_EXTERNAL_REVIEW_SOURCES,
  ExternalReviewSources,
  ExternalImportResult,
  ExternalImportStatus,
  FindingLinks,
  FindingSkillDraft,
  EXTERNAL_SOURCE_DEVDIGEST,
} from '@devdigest/shared/contracts/external-findings.js';
import { Finding } from '@devdigest/shared/contracts/findings.js';
import { FindingRecord, ReviewRecord } from '@devdigest/shared/contracts/review-api.js';
import { PrReviewComment, SettingsKnown } from '@devdigest/shared/contracts/platform.js';
import { SkillUpdateInput, SkillVersion } from '@devdigest/shared/contracts/skills.js';
import { EvalCaseSource } from '@devdigest/shared/contracts/eval-pipeline.js';

const oldFinding = {
  id: 'f1',
  review_id: 'r1',
  severity: 'WARNING',
  category: 'bug',
  title: 't',
  rationale: 'why',
  file: 'a.ts',
  start_line: 1,
  end_line: 1,
  confidence: 0.5,
  accepted_at: null,
  dismissed_at: null,
};

describe('external findings contracts', () => {
  it('accepts the default source map', () => {
    // Expected: Copilot and Aikido defaults are a valid map.
    expect(ExternalReviewSources.safeParse(DEFAULT_EXTERNAL_REVIEW_SOURCES).success).toBe(true);
    expect(DEFAULT_EXTERNAL_REVIEW_SOURCES.map((s) => s.source)).toEqual(['copilot', 'aikido']);
  });

  it('rejects a 21st mapping', () => {
    // Expected: the array is capped at 20 entries.
    const many = Array.from({ length: 21 }, (_, i) => ({ login: `u${i}`, source: `s${i}` }));
    expect(ExternalReviewSources.safeParse(many.slice(0, 20)).success).toBe(true);
    expect(ExternalReviewSources.safeParse(many).success).toBe(false);
  });

  it('rejects a bad source label', () => {
    // Expected: uppercase and spaces are not allowed; 31 chars is too long.
    expect(ExternalReviewSources.safeParse([{ login: 'x', source: 'Bad Label' }]).success).toBe(false);
    expect(ExternalReviewSources.safeParse([{ login: 'x', source: 'a'.repeat(31) }]).success).toBe(false);
    expect(ExternalReviewSources.safeParse([{ login: 'x', source: '' }]).success).toBe(false);
  });

  it('rejects the reserved label devdigest, allows human', () => {
    // Expected: `devdigest` marks our own findings; `human` is a normal label.
    expect(ExternalReviewSources.safeParse([{ login: 'x', source: 'devdigest' }]).success).toBe(false);
    expect(ExternalReviewSources.safeParse([{ login: 'x', source: 'human' }]).success).toBe(true);
  });

  it('SkillUpdateInput accepts expected_version (additive)', () => {
    expect(SkillUpdateInput.safeParse({ body: 'b', expected_version: 2 }).success).toBe(true);
    expect(SkillUpdateInput.safeParse({ body: 'b', expected_version: 0 }).success).toBe(false);
  });

  it('keeps an old FindingRecord and ReviewRecord fixture valid', () => {
    // Expected: no new field is required (NF-8).
    expect(FindingRecord.safeParse(oldFinding).success).toBe(true);
    const review = {
      id: 'r1', pr_id: 'p1', agent_id: null, run_id: null, kind: 'review', verdict: null,
      summary: null, score: null, model: null, created_at: 'now', findings: [oldFinding],
    };
    expect(ReviewRecord.safeParse(review).success).toBe(true);
  });

  it('accepts a FindingRecord with external fields', () => {
    // Expected: source, external_id, html_url, author and flags parse.
    const r = FindingRecord.safeParse({
      ...oldFinding,
      source: 'copilot',
      external_id: 42,
      html_url: 'https://github.com/o/r/pull/1#discussion_r42',
      author: 'Copilot',
      flags: { edited: false, outdated: true, deleted_on_github: false, body_cut: false },
    });
    expect(r.success).toBe(true);
    expect(EXTERNAL_SOURCE_DEVDIGEST).toBe('devdigest');
  });

  it("allows category 'external' on a FindingRecord but not on an LLM Finding", () => {
    // Expected: imported comments parse as records; the LLM output schema stays closed.
    expect(FindingRecord.safeParse({ ...oldFinding, category: 'external' }).success).toBe(true);
    expect(FindingRecord.safeParse({ ...oldFinding, category: 'nope' }).success).toBe(false);
    expect(Finding.safeParse({ ...oldFinding, category: 'external' }).success).toBe(false);
  });

  it('defaults external_review_sources in settings', () => {
    // Expected: missing key falls back to the default map.
    const s = SettingsKnown.parse({});
    expect(s.external_review_sources).toEqual(DEFAULT_EXTERNAL_REVIEW_SOURCES);
  });

  it('parses import result, status and links', () => {
    // Expected: shapes from the plan parse; null state is allowed.
    const result = { imported: 1, updated: 0, unchanged: 2, flagged_deleted: 0, skipped_by_author: [{ author: 'bob', count: 3 }], truncated: false };
    expect(ExternalImportResult.safeParse(result).success).toBe(true);
    expect(ExternalImportStatus.safeParse({ last_attempt_at: null, last_success_at: null, last_error: null, last_result: null }).success).toBe(true);
    expect(FindingLinks.safeParse({ eval_case: null, skill_note: { skill_id: 's', skill_name: 'n', version: 2 } }).success).toBe(true);
    expect(FindingSkillDraft.safeParse({ finding_id: 'f', source: 'copilot', text: 't', change_note: 'c' }).success).toBe(true);
  });

  it('PrReviewComment user_type is optional and limited to User or Bot', () => {
    // Expected: absent and null are fine; other values fail.
    const base = { id: 1, path: 'a', line: 1, original_line: 1, side: 'RIGHT', body: 'b', user: 'u', created_at: 'n', html_url: 'h', in_reply_to_id: null, is_outdated: false };
    expect(PrReviewComment.safeParse(base).success).toBe(true);
    expect(PrReviewComment.safeParse({ ...base, user_type: null }).success).toBe(true);
    expect(PrReviewComment.safeParse({ ...base, user_type: 'Bot' }).success).toBe(true);
    expect(PrReviewComment.safeParse({ ...base, user_type: 'Org' }).success).toBe(false);
  });

  it('SkillUpdateInput counts from_finding as a key; SkillVersion change_note optional', () => {
    // Expected: from_finding alone passes the "Nothing to update" refine; empty still fails.
    expect(SkillUpdateInput.safeParse({}).success).toBe(false);
    expect(SkillUpdateInput.safeParse({ from_finding: { finding_id: '3f2504e0-4f89-41d3-9a0c-0305e82c3301' } }).success).toBe(true);
    expect(SkillUpdateInput.safeParse({ from_finding: { finding_id: 'nope' } }).success).toBe(false);
    expect(SkillVersion.safeParse({ version: 1, body: 'b', created_at: 'n', current: true }).success).toBe(true);
    expect(SkillVersion.safeParse({ version: 1, body: 'b', created_at: 'n', current: true, change_note: null }).success).toBe(true);
  });

  it('EvalCaseSource finding_source is optional', () => {
    // Expected: old shape without finding_source parses.
    const src = { kind: 'finding', finding_id: null, review_id: null, pr_id: null, pr_number: null, repo: null, head_sha: null, decision: null };
    expect(EvalCaseSource.safeParse(src).success).toBe(true);
    expect(EvalCaseSource.safeParse({ ...src, finding_source: 'aikido' }).success).toBe(true);
  });
});
