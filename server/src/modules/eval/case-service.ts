import { randomUUID } from 'node:crypto';
import type {
  EvalCaseDetail,
  EvalCaseDraft,
  EvalCaseDraftResponse,
  EvalCaseSaveInput,
  EvalCaseSource,
  EvalExpectation,
  EvalExpectedOutput,
} from '@devdigest/shared/contracts/eval-pipeline.js';
import type { Container } from '../../platform/container.js';
import { isUniqueViolation } from '../../platform/db-errors.js';
import { ConflictError, NotFoundError, ValidationError } from '../../platform/errors.js';
import {
  ACCEPT_OR_DISMISS_FIRST,
  DIFF_REDUCED,
  MAX_CASES_PER_OWNER,
  MAX_CASE_DIFF_CHARS,
  MAX_PR_BODY_CHARS,
  NO_FILES_MESSAGE,
  STALE_PREVIEW,
} from './constants.js';
import { diffTextFromPrFiles, filesInDiff, parseUnifiedDiff, reduceToFile } from './diff.js';
import { caseLastResult, toCaseDetail } from './helpers.js';
import { EvalRepository, type EvalCaseRow, type OwnerRef } from './repository.js';
import { caseNameFromTitle, expectationOutsideDiff, validateCase } from './validation.js';

const EVAL_OWNER_REQUIRED = 'Pick the agent or skill that should own this eval case';
const EXTERNAL_NO_LINE = 'This finding has no file or line (line 0), so it cannot become an eval case';

type Decision = 'accepted' | 'dismissed';

/** What the service needs from the Container (structural, so tests pass a small fake). */
export type CaseServiceContainer = Pick<Container, 'db' | 'reviewRepo'>;

interface BuiltDiff {
  diff: string;
  warnings: string[];
}

function constraintOf(err: unknown): string {
  const e = err as { constraint_name?: string; constraint?: string; cause?: unknown; message?: string };
  const own = e?.constraint_name ?? e?.constraint;
  if (own) return own;
  return e?.cause ? constraintOf(e.cause) : (e?.message ?? '');
}

/** Name / source unique violations become a readable 422 (AC-9, AC-16); anything else is rethrown. */
function mapUnique(err: unknown): never {
  if (isUniqueViolation(err)) {
    if (constraintOf(err).includes('source_finding')) {
      throw new ValidationError('A case already exists for this finding');
    }
    throw new ValidationError('Name is already used by another case of this owner');
  }
  throw err;
}

export class EvalCaseService {
  private repo: EvalRepository;

  constructor(
    private container: CaseServiceContainer,
    repo?: EvalRepository,
  ) {
    this.repo = repo ?? new EvalRepository(container.db);
  }

  // ---- reads ---------------------------------------------------------------

  async list(ws: string, owner: OwnerRef): Promise<EvalCaseDetail[]> {
    await this.requireOwner(ws, owner);
    const [rows, last] = await Promise.all([this.repo.listCases(ws, owner), this.repo.lastResultPerCase(ws, owner)]);
    return rows.map((row) => this.detail(row, last));
  }

  async get(ws: string, id: string): Promise<EvalCaseDetail> {
    const row = await this.repo.getCase(ws, id);
    if (!row) throw new NotFoundError('Eval case not found');
    const last = await this.repo.lastResultPerCase(ws, { kind: row.ownerKind, id: row.ownerId });
    return this.detail(row, last);
  }

  // ---- finding -> draft ----------------------------------------------------

  /** AC-1..AC-10: preview for "Turn into eval case". Stores nothing. */
  async draftFromFinding(ws: string, findingId: string, ownerArg?: OwnerRef): Promise<EvalCaseDraftResponse> {
    const ctx = await this.findingFor(ws, findingId, ownerArg);
    const owner = ctx.owner;
    const existing = await this.repo.getBySourceFinding(ws, owner, findingId);
    if (existing) {
      const last = await this.repo.lastResultPerCase(ws, owner);
      return { existing_case: this.detail(existing, last), draft: null };
    }
    const built = await this.buildDiff(ctx.pull.id, ctx.finding.file);
    const expectation = this.expectationFor(ctx);
    const meta = this.metaFor(ctx.pull);
    const warnings = [...built.warnings];
    const parsed = parseUnifiedDiff(built.diff);
    if (built.diff) {
      const outside = expectationOutsideDiff(parsed, expectation);
      if (outside) warnings.push(`Finding is not inside the frozen diff: ${outside}`);
    }
    const expected: EvalExpectedOutput = { expectations: [expectation], strict: false };
    const draft: EvalCaseDraft = {
      owner_kind: owner.kind,
      owner_id: owner.id,
      name: caseNameFromTitle(ctx.finding.title),
      input_diff: built.diff,
      input_files: filesInDiff(parsed),
      input_meta: meta,
      expected_output: expected,
      notes: null,
      status: ctx.decision === 'dismissed' ? 'draft' : 'active',
      source: this.sourceFor(ctx, false),
      expected,
      pr_meta: meta,
      warnings,
    };
    return { existing_case: null, draft };
  }

  // ---- writes (each one locks the owner counter row first) -------------------

  async create(ws: string, owner: OwnerRef, input: EvalCaseSaveInput): Promise<EvalCaseDetail> {
    await this.requireOwner(ws, owner);
    this.checkSizes(input);

    let source: EvalCaseSource = manualSource();
    let findingId: string | null = null;
    let status: 'draft' | 'active' = 'active';
    if (input.finding_id) {
      const ctx = await this.findingFor(ws, input.finding_id, owner);
      // An external finding has no agent: any existing agent or skill owner may take it (checked in findingFor).
      if (!ctx.external && (owner.kind !== 'agent' || ctx.owner.id !== owner.id)) {
        throw new NotFoundError('Finding not found');
      }
      if (input.preview_head_sha !== ctx.pull.headSha || input.preview_decision !== ctx.decision) {
        throw new ConflictError(STALE_PREVIEW);
      }
      const built = await this.buildDiff(ctx.pull.id, ctx.finding.file);
      source = this.sourceFor(ctx, input.diff !== built.diff);
      findingId = input.finding_id;
      status = ctx.decision === 'dismissed' && !input.confirm ? 'draft' : 'active';
    }

    try {
      const row = await this.container.db.transaction(async (tx) => {
        await this.repo.lockOwner(tx, ws, owner);
        if ((await this.repo.countByOwner(ws, owner, tx)) >= MAX_CASES_PER_OWNER) {
          throw new ValidationError(`An owner can have at most ${MAX_CASES_PER_OWNER} eval cases`);
        }
        if (findingId && (await this.repo.getBySourceFinding(ws, owner, findingId, tx))) {
          throw new ValidationError('A case already exists for this finding');
        }
        const names = (await this.repo.listCases(ws, owner, tx)).map((c) => c.name);
        this.validateOrThrow(input, names);
        const inserted = await this.repo.insertCase(
          {
            workspaceId: ws,
            ownerKind: owner.kind,
            ownerId: owner.id,
            agentId: owner.kind === 'agent' ? owner.id : null,
            skillId: owner.kind === 'skill' ? owner.id : null,
            name: input.name.trim(),
            status,
            ...this.contentColumns(input),
            source,
            sourceFindingId: findingId,
          },
          tx,
        );
        if (status === 'active') await this.repo.bumpDatasetVersion(tx, ws, owner);
        return inserted;
      });
      return toCaseDetail(row, null);
    } catch (err) {
      return mapUnique(err);
    }
  }

  async update(ws: string, id: string, input: EvalCaseSaveInput): Promise<EvalCaseDetail> {
    const pre = await this.repo.getCase(ws, id);
    if (!pre) throw new NotFoundError('Eval case not found');
    this.checkSizes(input);
    const owner: OwnerRef = { kind: pre.ownerKind, id: pre.ownerId };
    try {
      const row = await this.container.db.transaction(async (tx) => {
        await this.repo.lockOwner(tx, ws, owner);
        const current = await this.repo.getCase(ws, id, tx);
        if (!current) throw new NotFoundError('Eval case not found');
        const names = (await this.repo.listCases(ws, owner, tx)).filter((c) => c.id !== id).map((c) => c.name);
        this.validateOrThrow(input, names);
        const detail = toCaseDetail(current, null);
        const diffChanged = input.diff !== (current.inputDiff ?? '');
        // The source reference is kept; only `edited` can change (AC-17, AC-17b).
        const source: EvalCaseSource =
          detail.source.kind === 'finding' && diffChanged ? { ...detail.source, edited: true } : detail.source;
        const updated = await this.repo.updateCase(
          ws,
          id,
          { name: input.name.trim(), ...this.contentColumns(input), source },
          tx,
        );
        if (!updated) throw new NotFoundError('Eval case not found');
        if (current.status === 'active') await this.repo.bumpDatasetVersion(tx, ws, owner);
        return updated;
      });
      return this.get(ws, row.id);
    } catch (err) {
      return mapUnique(err);
    }
  }

  /** draft -> active. A second confirm is a no-op: the case is returned unchanged, no bump (AC-18). */
  async confirm(ws: string, id: string): Promise<EvalCaseDetail> {
    const pre = await this.repo.getCase(ws, id);
    if (!pre) throw new NotFoundError('Eval case not found');
    const owner: OwnerRef = { kind: pre.ownerKind, id: pre.ownerId };
    await this.container.db.transaction(async (tx) => {
      await this.repo.lockOwner(tx, ws, owner);
      const confirmed = await this.repo.confirmDraft(tx, ws, id);
      if (confirmed) await this.repo.bumpDatasetVersion(tx, ws, owner);
    });
    return this.get(ws, id);
  }

  /** Existing runs keep their frozen copy (AC-19). Bumps only when the deleted case was active. */
  async delete(ws: string, id: string): Promise<void> {
    const pre = await this.repo.getCase(ws, id);
    if (!pre) throw new NotFoundError('Eval case not found');
    const owner: OwnerRef = { kind: pre.ownerKind, id: pre.ownerId };
    await this.container.db.transaction(async (tx) => {
      await this.repo.lockOwner(tx, ws, owner);
      const removed = await this.repo.deleteCase(ws, id, tx);
      if (!removed) throw new NotFoundError('Eval case not found');
      if (removed.status === 'active') await this.repo.bumpDatasetVersion(tx, ws, owner);
    });
  }

  // ---- helpers -------------------------------------------------------------

  private async requireOwner(ws: string, owner: OwnerRef): Promise<void> {
    if ((await this.repo.ownerName(ws, owner)) === undefined) throw new NotFoundError('Owner not found');
  }

  private detail(row: EvalCaseRow, last: Awaited<ReturnType<EvalRepository['lastResultPerCase']>>): EvalCaseDetail {
    const base = toCaseDetail(row, null);
    const trials = last.filter((r) => r.caseId === row.id);
    return { ...base, last_result: caseLastResult(trials, base.expected) };
  }

  private checkSizes(input: EvalCaseSaveInput): void {
    if (input.diff.length > MAX_CASE_DIFF_CHARS) throw new ValidationError('Diff is too large');
  }

  private validateOrThrow(input: EvalCaseSaveInput, existingNames: string[]): void {
    const reasons = validateCase({ name: input.name, diff: input.diff, expected: input.expected }, existingNames);
    if (reasons.length > 0) throw new ValidationError(reasons.join('; '), { reasons });
  }

  private contentColumns(input: EvalCaseSaveInput) {
    return {
      inputDiff: input.diff,
      inputFiles: filesInDiff(parseUnifiedDiff(input.diff)),
      inputMeta: { title: input.pr_meta.title, body: input.pr_meta.body.slice(0, MAX_PR_BODY_CHARS) },
      expectedOutput: input.expected,
      notes: input.notes,
    };
  }

  /**
   * Finding + review + PR, only when it belongs to this workspace and has a decision.
   * An agent finding uses its agent as owner. An external finding (no agent, source != devdigest)
   * needs `ownerArg` (an existing agent or skill of the workspace) and a usable file + line.
   */
  private async findingFor(ws: string, findingId: string, ownerArg?: OwnerRef) {
    const ctx = await this.container.reviewRepo.findingContext(findingId);
    if (!ctx || ctx.review.workspaceId !== ws || ctx.pull.workspaceId !== ws) {
      throw new NotFoundError('Finding not found');
    }
    const reviewSource = (ctx.review as { source?: string | null }).source ?? 'devdigest';
    const external = !ctx.review.agentId && reviewSource !== 'devdigest';
    if (!ctx.review.agentId && !external) {
      throw new NotFoundError('The agent that produced this finding no longer exists');
    }
    const decision: Decision | null = ctx.finding.acceptedAt ? 'accepted' : ctx.finding.dismissedAt ? 'dismissed' : null;
    if (!decision) throw new ValidationError(ACCEPT_OR_DISMISS_FIRST);
    let owner: OwnerRef;
    if (external) {
      if (!ownerArg) {
        throw new ValidationError(EVAL_OWNER_REQUIRED, { code: 'eval_owner_required' });
      }
      if (!ctx.finding.file || !(ctx.finding.startLine >= 1)) {
        throw new ValidationError(EXTERNAL_NO_LINE, { code: 'eval_external_no_line' });
      }
      owner = ownerArg;
      if ((await this.repo.ownerName(ws, owner)) === undefined) throw new NotFoundError('Owner not found');
    } else {
      owner = { kind: 'agent', id: ctx.review.agentId as string };
      if ((await this.repo.ownerName(ws, owner)) === undefined) {
        throw new NotFoundError('The agent that produced this finding no longer exists');
      }
    }
    const repoRow = await this.container.reviewRepo.getRepo(ctx.pull.repoId);
    return { ...ctx, decision, owner, external, reviewSource, repoName: repoRow?.fullName ?? null };
  }

  /** AC-6 / AC-7: diff from the stored `pr_files` patches; one file when the PR diff is too large. */
  private async buildDiff(prId: string, findingFile: string): Promise<BuiltDiff> {
    const files = await this.container.reviewRepo.getPrFiles(prId);
    const full = diffTextFromPrFiles(files);
    if (!full) return { diff: '', warnings: [NO_FILES_MESSAGE] };
    if (full.length <= MAX_CASE_DIFF_CHARS) return { diff: full, warnings: [] };
    const reduced = reduceToFile(files, findingFile);
    const warnings = [DIFF_REDUCED(findingFile)];
    if (!reduced || reduced.length > MAX_CASE_DIFF_CHARS) warnings.push(NO_FILES_MESSAGE);
    return { diff: reduced.length <= MAX_CASE_DIFF_CHARS ? reduced : '', warnings };
  }

  private expectationFor(ctx: Awaited<ReturnType<EvalCaseService['findingFor']>>): EvalExpectation {
    const f = ctx.finding;
    const base = { id: randomUUID(), file: f.file, start_line: f.startLine, end_line: f.endLine, note: null };
    if (ctx.decision === 'accepted') {
      return {
        ...base,
        kind: 'must_find',
        severity: f.severity as EvalExpectation['severity'],
        // 'external' is not a FindingCategory, so an external finding gets no category.
        category: ctx.external ? null : (f.category as EvalExpectation['category']),
      };
    }
    return { ...base, kind: 'must_not_flag', severity: null, category: null };
  }

  private metaFor(pull: { title: string; body: string | null }) {
    return { title: pull.title, body: (pull.body ?? '').slice(0, MAX_PR_BODY_CHARS) };
  }

  private sourceFor(ctx: Awaited<ReturnType<EvalCaseService['findingFor']>>, edited: boolean): EvalCaseSource {
    return {
      kind: 'finding',
      finding_id: ctx.finding.id,
      review_id: ctx.review.id,
      pr_id: ctx.pull.id,
      pr_number: ctx.pull.number,
      repo: ctx.repoName,
      head_sha: ctx.pull.headSha,
      decision: ctx.decision,
      edited,
      finding_source: ctx.reviewSource,
    };
  }
}

function manualSource(): EvalCaseSource {
  return {
    kind: 'manual',
    finding_id: null,
    review_id: null,
    pr_id: null,
    pr_number: null,
    repo: null,
    head_sha: null,
    decision: null,
    edited: false,
  };
}
