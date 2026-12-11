import type {
  AttachmentsView,
  DocAttachedTo,
  DocAttachmentToggleBody,
  ProjectDoc,
  ProjectDocContent,
  ProjectDocList,
  ProjectDocType,
  ResolvedProjectDoc,
  SetAttachmentsBody,
} from '@devdigest/shared/contracts/project-context.js';
import type { Container } from '../../platform/container.js';
import { ConfigError, NotFoundError, ValidationError } from '../../platform/errors.js';
import { MAX_CHECKOUT_FILE_BYTES } from '../../platform/contained-read.js';
import { cloneExists, readCloneDoc, walkCloneFiles, type CloneFileMeta } from '../../platform/clone-docs.js';
import {
  DEFAULT_PROJECT_CONTEXT_ROOTS,
  PROJECT_CONTEXT_BUDGET_TOKENS,
  PROJECT_DOC_LIST_CAP,
  PROJECT_DOC_MAX_BYTES,
  SKIP_DIR_NAMES,
} from './constants.js';
import {
  applyBudget,
  buildDocList,
  classifyDoc,
  countUsedByAgents,
  isExcludedPath,
  matchesRoots,
  nextOwnerSet,
  notInRepo,
  orderAndDedupe,
  validateRoots,
} from './helpers.js';
import { ProjectContextRepository, type OwnerKind, type RepoRef } from './repository.js';

interface ListedDoc {
  file: CloneFileMeta;
  type: ProjectDocType;
}

type MetaList =
  | { status: 'not_cloned'; docs: ListedDoc[]; truncated: false }
  | { status: 'ok'; docs: ListedDoc[]; truncated: boolean };

/** `budget`: undefined = default PC budget, number = custom, null = no budget step. */
export interface ResolveOptions {
  budget?: number | null;
}

/** Estimate used when a file is not tokenized (over the size limit or unreadable). */
const estimateTokens = (sizeBytes: number): number => Math.ceil(sizeBytes / 4);

/**
 * Project Context use cases: list documents of a repo clone, preview one, manage
 * (owner, path) attachments and resolve attached documents to text at run start.
 * Never calls agents/skills update (attachments do not bump versions, AC-18) and
 * never touches the git port, an LLM or the network.
 */
export class ProjectContextService {
  private rootsCache?: string[];

  constructor(
    private container: Container,
    private repo: ProjectContextRepository = new ProjectContextRepository(container.db),
  ) {}

  /** Configured roots (or defaults). Validated once; a bad glob is a ConfigError naming it. */
  roots(): string[] {
    if (this.rootsCache) return this.rootsCache;
    const roots = [...(this.container.config.projectContextRoots ?? DEFAULT_PROJECT_CONTEXT_ROOTS)];
    try {
      validateRoots(roots);
    } catch (e) {
      throw new ConfigError((e as Error).message);
    }
    return (this.rootsCache = roots);
  }

  // ---- listing -------------------------------------------------------------

  async listDocs(ws: string, repoId: string): Promise<ProjectDocList> {
    const repo = await this.requireRepo(ws, repoId);
    const roots = this.roots();
    const meta = await this.listMeta(repo);
    if (meta.status === 'not_cloned') return { status: 'not_cloned', roots, truncated: false, docs: [] };

    const [attachments, links] = await Promise.all([this.repo.listAll(ws), this.repo.enabledSkillLinks(ws)]);
    const used = countUsedByAgents(
      attachments.map((a) => ({
        ownerKind: a.ownerKind,
        ownerId: (a.ownerKind === 'agent' ? a.agentId : a.skillId) ?? '',
        path: a.path,
      })),
      links,
    );

    const docs: ProjectDoc[] = [];
    for (const { file, type } of meta.docs) {
      let tokens = estimateTokens(file.sizeBytes);
      let estimated = true;
      if (file.sizeBytes <= PROJECT_DOC_MAX_BYTES) {
        const r = await readCloneDoc(repo.clonePath!, file.rel, { maxBytes: PROJECT_DOC_MAX_BYTES, mode: 'strict' });
        if (r.ok) {
          tokens = this.container.tokenizer.count(r.text);
          estimated = false;
        }
      }
      docs.push({
        path: file.rel,
        type,
        size_bytes: file.sizeBytes,
        tokens,
        tokens_estimated: estimated,
        updated_at: file.mtime.toISOString(),
        used_by_agents: used.get(file.rel) ?? 0,
      });
    }
    return { status: 'ok', roots, truncated: meta.truncated, docs };
  }

  /** Full text (prefix mode up to 2 MB) of a LISTED path. Unlisted -> `undefined`, nothing is read. */
  async getDocContent(ws: string, repoId: string, path: string): Promise<ProjectDocContent | undefined> {
    const repo = await this.requireRepo(ws, repoId);
    const meta = await this.listMeta(repo);
    const hit = meta.docs.find((d) => d.file.rel === path);
    if (!hit || !repo.clonePath) return undefined;
    const r = await readCloneDoc(repo.clonePath, path, { maxBytes: MAX_CHECKOUT_FILE_BYTES, mode: 'prefix' });
    if (!r.ok) return undefined;
    return {
      path,
      type: hit.type,
      tokens: this.container.tokenizer.count(r.text),
      text: r.text,
      truncated: r.truncated,
    };
  }

  // ---- attachments ---------------------------------------------------------

  async getAttachments(ws: string, kind: OwnerKind, ownerId: string, repoId: string): Promise<AttachmentsView> {
    await this.requireOwner(ws, kind, ownerId);
    const repo = await this.requireRepo(ws, repoId);
    const meta = await this.listMeta(repo);
    const paths = (await this.repo.listByOwner(ws, kind, ownerId)).map((r) => r.path);
    return { repo_id: repoId, paths, not_in_repo: notInRepo(paths, meta.docs.map((d) => d.file.rel)) };
  }

  /** Editor save: replace scoped to the repo-visible set (see plan, "Attachment save semantics"). */
  async setAttachments(ws: string, kind: OwnerKind, ownerId: string, body: SetAttachmentsBody): Promise<AttachmentsView> {
    await this.requireOwner(ws, kind, ownerId);
    const repo = await this.requireRepo(ws, body.repo_id);
    const meta = await this.listMeta(repo);
    const listed = new Map(meta.docs.map((d) => [d.file.rel, d.file]));
    const current = (await this.repo.listByOwner(ws, kind, ownerId)).map((r) => r.path);
    const currentSet = new Set(current);

    const detach = body.detach ?? [];
    const change = nextOwnerSet(current, listed.keys(), body.paths, detach);
    // A new path must be listed (AC-19). An already attached unlisted path is simply kept.
    for (const p of body.paths) {
      if (!listed.has(p) && !currentSet.has(p)) throw new ValidationError(`Document not found in this repo: ${p}`);
    }
    this.assertAttachable(change.add, listed);

    await this.container.db.transaction(async (tx) => {
      await this.repo.applyOwnerChange(ws, kind, ownerId, change, tx);
    });
    return this.getAttachments(ws, kind, ownerId, body.repo_id);
  }

  async getAttachedTo(ws: string, repoId: string, path: string): Promise<DocAttachedTo> {
    await this.requireRepo(ws, repoId);
    return this.attachedTo(ws, path);
  }

  /** Page toggle: add or remove one row (AC-13). */
  async setDocAttachment(ws: string, repoId: string, body: DocAttachmentToggleBody): Promise<DocAttachedTo> {
    const repo = await this.requireRepo(ws, repoId);
    await this.requireOwner(ws, body.owner_kind, body.owner_id);
    if (body.attached) {
      const meta = await this.listMeta(repo);
      const listed = new Map(meta.docs.map((d) => [d.file.rel, d.file]));
      if (!listed.has(body.path)) throw new ValidationError(`Document not found in this repo: ${body.path}`);
      this.assertAttachable([body.path], listed);
    }
    await this.repo.setOne(ws, body.owner_kind, body.owner_id, body.path, body.attached);
    return this.attachedTo(ws, body.path);
  }

  // ---- run-time resolve (AC-39) ---------------------------------------------

  /** AC-39 service API for other features (no HTTP endpoint): repo is loaded scoped by `ws`. */
  async resolveForAgentRepo(
    ws: string,
    agentId: string,
    repoId: string,
    opts: ResolveOptions = {},
  ): Promise<ResolvedProjectDoc[]> {
    const repo = await this.requireRepo(ws, repoId);
    return this.resolveForAgent(ws, agentId, { id: repo.id, clonePath: repo.clonePath }, opts);
  }

  /**
   * Resolve the agent's attached documents (direct, then enabled linked skills in link order)
   * against the working tree of `repo`. Reads files only; never the git port, an LLM or the network.
   * Result order = resolve order; `text` is the raw document (null when skipped).
   * `opts.budget`: undefined = the default 16 000-token budget, a number = that budget,
   * null = unbudgeted (no document is `over_budget`; every other skip reason stays).
   */
  async resolveForAgent(
    ws: string,
    agentId: string,
    repo: { id: string; clonePath: string | null },
    opts: ResolveOptions = {},
  ): Promise<ResolvedProjectDoc[]> {
    const agent = await this.container.agentsRepo.getById(ws, agentId);
    if (!agent) throw new NotFoundError('Agent not found');
    const roots = this.roots();

    const agentPaths = (await this.repo.listByOwner(ws, 'agent', agent.id)).map((r) => r.path);
    const links = await this.container.agentsRepo.linkedSkills(agent.id);
    const skills: { id: string; name: string; paths: string[] }[] = [];
    for (const { skill } of links) {
      if (!skill.enabled || skill.workspaceId !== ws) continue;
      const paths = (await this.repo.listByOwner(ws, 'skill', skill.id)).map((r) => r.path);
      skills.push({ id: skill.id, name: skill.name, paths });
    }
    const entries = orderAndDedupe({ id: agent.id, name: agent.name, paths: agentPaths }, skills);
    if (entries.length === 0) return [];

    const cloned = !!repo.clonePath && (await cloneExists(repo.clonePath));
    const typeOf = (p: string): ProjectDocType => classifyDoc(p, roots)?.type ?? 'other';
    const skip = (e: (typeof entries)[number], reason: NonNullable<ResolvedProjectDoc['reason']>): ResolvedProjectDoc => ({
      path: e.path,
      type: typeOf(e.path),
      origin: e.origin,
      status: 'skipped',
      reason,
      tokens: 0,
      text: null,
    });

    const outcomes: (ResolvedProjectDoc | { readable: { text: string; tokens: number } })[] = [];
    for (const e of entries) {
      if (!cloned) {
        outcomes.push(skip(e, 'clone_missing'));
        continue;
      }
      if (isExcludedPath(e.path) || !matchesRoots(e.path, roots)) {
        outcomes.push(skip(e, 'not_allowed'));
        continue;
      }
      const r = await readCloneDoc(repo.clonePath!, e.path, {
        maxBytes: PROJECT_DOC_MAX_BYTES,
        mode: 'strict',
        skipDirNames: SKIP_DIR_NAMES,
      });
      if (!r.ok) {
        outcomes.push(skip(e, r.reason));
        continue;
      }
      outcomes.push({ readable: { text: r.text, tokens: this.container.tokenizer.count(r.text) } });
    }

    const readable = entries
      .map((e, i) => ({ e, o: outcomes[i]! }))
      .filter((x): x is { e: (typeof entries)[number]; o: { readable: { text: string; tokens: number } } } => 'readable' in x.o)
      .map((x) => ({ e: x.e, ...x.o.readable }));
    const budget = opts.budget === undefined ? PROJECT_CONTEXT_BUDGET_TOKENS : opts.budget;
    const { overBudget } = budget === null ? { overBudget: [] } : applyBudget(readable, budget);
    const over = new Set(overBudget.map((c) => c.e.path));

    return entries.map((e, i): ResolvedProjectDoc => {
      const o = outcomes[i]!;
      if (!('readable' in o)) return o;
      if (over.has(e.path)) return skip(e, 'over_budget');
      return {
        path: e.path,
        type: typeOf(e.path),
        origin: e.origin,
        status: 'attached',
        reason: null,
        tokens: o.readable.tokens,
        text: o.readable.text,
      };
    });
  }

  // ---- internals -------------------------------------------------------------

  private async requireRepo(ws: string, repoId: string): Promise<RepoRef> {
    const repo = await this.repo.getRepo(ws, repoId);
    if (!repo) throw new NotFoundError('Repo not found');
    return repo;
  }

  private async requireOwner(ws: string, kind: OwnerKind, id: string): Promise<void> {
    if (!(await this.repo.ownerExists(ws, kind, id))) {
      throw new NotFoundError(kind === 'agent' ? 'Agent not found' : 'Skill not found');
    }
  }

  /** Metadata-only list (no body reads): walk + classify + cap. */
  private async listMeta(repo: RepoRef): Promise<MetaList> {
    if (!repo.clonePath || !(await cloneExists(repo.clonePath))) {
      return { status: 'not_cloned', docs: [], truncated: false };
    }
    const files = await walkCloneFiles(repo.clonePath, { skipDirNames: SKIP_DIR_NAMES });
    const { docs, truncated } = buildDocList(files, this.roots(), PROJECT_DOC_LIST_CAP);
    return { status: 'ok', docs, truncated };
  }

  private assertAttachable(paths: string[], listed: Map<string, CloneFileMeta>): void {
    for (const p of paths) {
      const f = listed.get(p);
      if (!f) throw new ValidationError(`Document not found in this repo: ${p}`);
      if (f.sizeBytes > PROJECT_DOC_MAX_BYTES) {
        throw new ValidationError(`Document is larger than ${PROJECT_DOC_MAX_BYTES} bytes: ${p}`);
      }
    }
  }

  private async attachedTo(ws: string, path: string): Promise<DocAttachedTo> {
    const owners = await this.repo.ownersForPath(ws, path);
    const pick = (k: OwnerKind) => owners.filter((o) => o.kind === k).map((o) => ({ id: o.id, name: o.name }));
    return { path, agents: pick('agent'), skills: pick('skill') };
  }
}
