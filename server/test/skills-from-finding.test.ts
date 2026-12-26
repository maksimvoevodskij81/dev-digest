import { describe, it, expect } from 'vitest';
import {
  buildFindingSkillDraft,
  findingChangeNote,
  SKILL_DRAFT_RATIONALE_MAX,
} from '../src/modules/skills/helpers.js';

const base = {
  id: '11111111-1111-4111-8111-111111111111',
  title: 'Missing null check',
  rationale: 'The value can be null here.',
  file: 'src/a.ts',
  startLine: 12,
  source: 'copilot',
  htmlUrl: 'https://github.com/o/r/pull/1#discussion_r1',
};

describe('buildFindingSkillDraft', () => {
  it('contains title, file, line, source and the github link', () => {
    const { text, change_note } = buildFindingSkillDraft(base);
    // expected: every fact the owner needs is in the text
    expect(text).toContain('Missing null check');
    expect(text).toContain('src/a.ts:12');
    expect(text).toContain('copilot');
    expect(text).toContain('https://github.com/o/r/pull/1#discussion_r1');
    // expected: note names the finding id and the source
    expect(change_note).toBe(findingChangeNote(base));
    expect(change_note).toContain(base.id);
    expect(change_note).toContain('source: copilot');
  });

  it('leaves out a link that is not an https://github.com/ URL', () => {
    // expected: no javascript: or foreign link reaches the draft
    expect(buildFindingSkillDraft({ ...base, htmlUrl: 'javascript:alert(1)' }).text).not.toContain('Link:');
    expect(buildFindingSkillDraft({ ...base, htmlUrl: 'http://github.com/x' }).text).not.toContain('Link:');
    expect(buildFindingSkillDraft({ ...base, htmlUrl: null }).text).not.toContain('Link:');
  });

  it('keeps a <script> title as inert text', () => {
    // expected: text is returned verbatim, never executed or rewritten into markup
    const { text } = buildFindingSkillDraft({ ...base, title: '<script>alert(1)</script>' });
    expect(text).toContain('- <script>alert(1)</script>');
  });

  it('cuts a long rationale to 1,500 chars', () => {
    // expected: the long part is dropped, a short marker is added
    const { text } = buildFindingSkillDraft({ ...base, rationale: 'x'.repeat(5000) });
    expect(text).toContain('x'.repeat(SKILL_DRAFT_RATIONALE_MAX));
    expect(text).not.toContain('x'.repeat(SKILL_DRAFT_RATIONALE_MAX + 1));
  });
});
