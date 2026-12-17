/** One skill inside the trace's skills prompt block. `title` is null for text
    that precedes the first `### name (vN)` header. */
export interface SkillSection {
  title: string | null;
  body: string;
}

/** A skill header written by the run executor: `### <name> (v<version>)`. */
const SKILL_HEADER = /^### (.+\(v\d+\))\s*$/;

/**
 * Split the assembled skills text into one section per `### name (vN)` header.
 * Only that exact header shape starts a section, so a `###` heading inside a
 * skill body stays part of that skill. Blank leading text is dropped.
 */
export function splitSkillSections(text: string): SkillSection[] {
  const sections: SkillSection[] = [];
  let current: { title: string | null; lines: string[] } = { title: null, lines: [] };
  const flush = () => {
    const body = current.lines.join("\n").trim();
    if (current.title !== null || body) sections.push({ title: current.title, body });
  };
  for (const line of text.split(/\r?\n/)) {
    const m = SKILL_HEADER.exec(line);
    if (m) {
      flush();
      current = { title: m[1]!.trim(), lines: [] };
    } else {
      current.lines.push(line);
    }
  }
  flush();
  return sections;
}
