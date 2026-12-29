/**
 * C# extractor for the code index: declarations, usages, endpoints, timers and file edges.
 *
 * shortcut: a scanner over text with comments and strings blanked, not a compiler. It does not see a call
 * inside an interpolated string or a call on a `var` whose type the file never names. Move to a real
 * C# grammar (`@ast-grep/lang-csharp`) if that hides callers that matter.
 */
import { extname, posix } from 'node:path';
import { readContainedFile } from '../../platform/contained-read.js';

export interface CsharpSymbol {
  name: string;
  kind: string;
  line: number;
  endLine: number;
  exported: boolean;
  signature: string;
}

interface CsharpType {
  name: string;
  namespace: string;
  kind: string;
  /** Names in the base list, without namespace and generic arguments. */
  bases: string[];
}

export interface CsharpFile {
  symbols: CsharpSymbol[];
  /** `name:line` of every declaration, interface members too. */
  declared: Set<string>;
  types: CsharpType[];
  /** Names of extension methods (`static X Foo(this Y y)`). */
  extensions: string[];
  namespaces: string[];
  usings: string[];
  globalUsings: string[];
  /** Same length and lines as the source, comments and text of strings replaced by spaces. */
  code: string;
}

export const isCsharp = (file: string): boolean => extname(file).toLowerCase() === '.cs';

/** Written by a tool. One EF Core `.Designer.cs` alone holds thousands of usages of the whole model. */
export const isGeneratedCsharp = (file: string): boolean => /(\.(designer|g|generated)|ModelSnapshot)\.cs$/i.test(file);

const MAX_SIGNATURE = 120;

const BLANK = new RegExp(
  [
    /\/\/[^\n]*/, // line comment
    /\/\*[\s\S]*?\*\//, // block comment
    /\$*("{3,})[\s\S]*?\1/, // raw string
    /(?:@\$?|\$@)"[^"]*(?:""[^"]*)*"/, // verbatim string
    /\$?"[^"\\\n]*(?:\\.[^"\\\n]*)*"/,
    /'(?:\\[^\n']+|\\'|[^'\\\n])'/, // char
    /^[ \t]*#[^\n]*/, // #region, #if
  ]
    .map((r) => r.source)
    .join('|'),
  'gm',
);

const blank = (source: string) => source.replace(BLANK, (m) => m.replace(/[^\n]/g, ' '));

const KEYWORDS = new Set(
  ('if for foreach while switch catch return using lock fixed when await typeof nameof sizeof default checked unchecked new ' +
    'throw base this is as in out ref params stackalloc where select from yield else do try finally get set init add remove ' +
    'public private protected internal static async virtual override sealed abstract readonly partial extern unsafe const event delegate').split(' '),
);
const NOT_A_NAME = `(?!(?:${[...KEYWORDS].join('|')})\\b)`;

const NAMESPACE = /^\s*namespace\s+([\w.]+)\s*$/;
const TYPE = /^(?:[\w\s]*\s)?(class|interface|struct|enum|record(?:\s+(?:class|struct))?)\s+(\w+)([\s\S]*)$/;
/** modifiers and return type (may hold a tuple), name, generic arguments, `(`. */
const METHOD = new RegExp(`^((?:[\\w.<>,\\[\\]?\\s]|\\([^()]*\\))*?\\s)${NOT_A_NAME}([A-Za-z_]\\w*)\\s*(?:<[\\w\\s,]*>)?\\s*\\(`);
const ATTRIBUTE = /^\s*\[(?:[^[\]]|\[[^[\]]*\])*\]/;

/** Offset of the first char that is neither space nor attribute. */
function skipAttributes(head: string): number {
  let at = 0;
  for (let m = ATTRIBUTE.exec(head); m; m = ATTRIBUTE.exec(head.slice(at))) at += m[0].length;
  return at;
}

/** `Foo<Bar>(x), Ns.IBaz where T : new()` -> Foo, IBaz. */
function baseNames(rest: string): string[] {
  const colon = rest.replace(/\([\s\S]*?\)/, (m) => ' '.repeat(m.length)).indexOf(':');
  if (colon < 0) return [];
  let list = rest.slice(colon + 1).split(/\bwhere\b/)[0]!.replace(/\([\s\S]*\)/, '');
  for (let prev = ''; prev !== list; ) {
    prev = list;
    list = list.replace(/<[^<>]*>/g, '');
  }
  return list.split(',').map((b) => b.trim().split('.').pop()!).filter((b) => /^\w+$/.test(b));
}

function lineCounter(text: string): (offset: number) => number {
  const starts = [0];
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) starts.push(i + 1);
  return (offset) => {
    let lo = 0;
    let hi = starts.length;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (starts[mid]! <= offset) lo = mid;
      else hi = mid;
    }
    return lo + 1;
  };
}

interface Scope {
  kind: 'namespace' | 'type' | 'body';
  name: string;
  /** Symbols that end with this scope. */
  open: CsharpSymbol[];
}

export function scanCsharp(source: string): CsharpFile {
  const code = blank(source);
  const lineAt = lineCounter(code);
  const out: CsharpFile = { symbols: [], declared: new Set(), types: [], extensions: [], namespaces: [], usings: [], globalUsings: [], code };
  for (const m of code.matchAll(/^\s*(global\s+)?using\s+(?:static\s+)?([\w.]+)\s*;/gm)) (m[1] ? out.globalUsings : out.usings).push(m[2]!);

  const scopes: Scope[] = [];
  let fileNamespace = '';
  const namespace = () => [fileNamespace, ...scopes.filter((s) => s.kind === 'namespace').map((s) => s.name)].filter(Boolean).join('.');
  const inBody = () => scopes.at(-1)?.kind === 'body';

  /** Reads one declaration head; returns the scope its `{` opens. */
  const declare = (start: number, end: number): Scope => {
    const raw = code.slice(start, end);
    const from = skipAttributes(raw);
    const head = raw.slice(from);
    const body: Scope = { kind: 'body', name: '', open: [] };
    if (inBody()) return body;

    const ns = NAMESPACE.exec(head);
    if (ns) return { kind: 'namespace', name: ns[1]!, open: [] };

    const at = start + from;
    const signature = head.split('=>')[0]!.replace(/\s+/g, ' ').trim().slice(0, MAX_SIGNATURE);
    const add = (name: string, kind: string, offset: number, exported: boolean) => {
      const line = lineAt(at + offset);
      const sym = { name, kind, line, endLine: Math.max(line, lineAt(end)), exported, signature };
      out.symbols.push(sym);
      out.declared.add(`${name}:${line}`);
      body.open.push(sym);
    };

    const type = TYPE.exec(head);
    if (type) {
      const [, keyword, name, rest] = type;
      // a record is used like a class
      const kind = keyword!.startsWith('record') ? 'class' : keyword!;
      add(name!, kind, head.indexOf(name!, type[0].indexOf(keyword!) + keyword!.length), !/\bprivate\b/.test(head.slice(0, head.indexOf(keyword!))));
      out.types.push({ name: name!, namespace: namespace(), kind, bases: baseNames(rest!) });
      return { ...body, kind: 'type', name: name! };
    }

    const owner = scopes.at(-1);
    const method = owner?.kind === 'type' ? METHOD.exec(head) : null;
    // `Foo(` with the name of its type is a constructor: the type itself stands for it
    if (method && method[2] !== owner!.name && !/\b(?:operator|delegate)\b/.test(method[1]!)) {
      const exported = /\b(?:public|internal|protected)\b/.test(method[1]!);
      const offset = method[0].indexOf(method[2]!, method[1]!.length);
      // both forms, as for the methods of a TypeScript class
      add(`${owner!.name}.${method[2]}`, 'method', offset, exported);
      add(method[2]!, 'method', offset, exported);
      if (/\bstatic\b/.test(method[1]!) && /^\s*this\s/.test(head.slice(method[0].length))) out.extensions.push(method[2]!);
    }
    return body;
  };

  let start = 0;
  // a `;` or `{` inside parentheses belongs to the head (default values, lambdas in attributes)
  let parens = 0;
  for (const m of code.matchAll(/[(){};]/g)) {
    const at = m.index;
    if (m[0] === '(') parens++;
    else if (m[0] === ')') parens = Math.max(0, parens - 1);
    else {
      if (parens > 0 && !inBody()) continue;
      parens = 0;
      if (m[0] === '{') scopes.push(declare(start, at));
      else if (m[0] === '}') for (const s of scopes.pop()?.open ?? []) s.endLine = lineAt(at);
      else {
        const scope = declare(start, at);
        if (scope.kind === 'namespace') fileNamespace = scope.name;
      }
      start = at + 1;
    }
  }
  out.namespaces = [...new Set([fileNamespace, ...out.types.map((t) => t.namespace)])];
  return dropInterfaceMembers(out);
}

/**
 * A call on `IFoo` runs the class behind it, so only the class owns the method. The interface stays as a type.
 * An interface member with the same name would make every such call ambiguous.
 */
function dropInterfaceMembers(file: CsharpFile): CsharpFile {
  const interfaces = file.symbols.filter((s) => s.kind === 'interface');
  file.symbols = file.symbols.filter((s) => s.kind !== 'method' || !interfaces.some((i) => i.line <= s.line && s.endLine <= i.endLine));
  return file;
}

/** Calls, `new X`, and types named in fields, parameters, generic arguments and base lists. */
export function csharpReferences(source: string): { toSymbol: string; line: number }[] {
  const { code, symbols, types, declared: seen } = scanCsharp(source);
  const lineAt = lineCounter(code);
  const out: { toSymbol: string; line: number }[] = [];
  const push = (name: string, line: number) => {
    const key = `${name}:${line}`;
    if (KEYWORDS.has(name) || seen.has(key)) return;
    seen.add(key);
    out.push({ toSymbol: name, line });
  };
  const constructors = new Set(types.map((t) => t.name));
  for (const re of [
    /\b([A-Za-z_]\w*)\s*(?:<[^;(){}]*?>)?\s*\(/g,
    /\bnew\s+(?:\w+\.)*([A-Z]\w*)/g,
    /\b([A-Z]\w*)(?:<[^;(){}]*?>)?(?:\[\])?\??\s+@?[a-z_]\w*\s*[,;)=]/g,
    /[<,]\s*([A-Z]\w*)\s*(?=[<>,?[])/g,
  ]) {
    for (const m of code.matchAll(re)) {
      const at = m.index + m[0].indexOf(m[1]!);
      // `public Foo(` inside class Foo is its constructor
      if (constructors.has(m[1]!) && /\b(?:public|private|protected|internal|static)\s+$/.test(code.slice(Math.max(0, at - 12), at)) && /^\w+\s*\(/.test(code.slice(at, at + m[1]!.length + 4))) continue;
      push(m[1]!, lineAt(at));
    }
  }
  for (const t of types) {
    const line = symbols.find((s) => s.name === t.name && s.kind === t.kind)?.line ?? 1;
    for (const b of t.bases) push(b, line);
  }
  return out;
}

const VERB = /\[\s*(?:[^[\]]*,\s*)?Http(Get|Post|Put|Patch|Delete|Head|Options)\b\s*(?:\(\s*(?:"([^"]*)")?)?/g;
const ROUTE = /\[\s*(?:[^[\]]*,\s*)?Route\s*\(\s*"([^"]*)"/g;
const MINIMAL = /\.Map(Get|Post|Put|Patch|Delete)\s*(?:<[^>]*>)?\s*\(\s*"([^"]*)"/g;
const FUNCTION = /\[\s*HttpTrigger\s*\(([^\]]*)\]/g;

const path = (...parts: string[]) => posix.join('/', ...parts).replace(/(.)\/$/, '$1');

/** "PUT /admin/tag-links" from controller attributes, minimal APIs and Azure Functions. */
export function csharpEndpoints(source: string): string[] {
  if (!/\bHttp(?:Get|Post|Put|Patch|Delete|Head|Options|Trigger)\b|\.Map(?:Get|Post|Put|Patch|Delete)\b/.test(source)) return [];
  const file = scanCsharp(source);
  // attributes in comments are blank in `code`: keep a match only when its first char is still there
  const matches = (re: RegExp) => [...source.matchAll(re)].filter((m) => file.code[m.index] === source[m.index]);
  const lineAt = lineCounter(source);
  const out = new Set<string>();

  for (const m of matches(MINIMAL)) out.add(`${m[1]!.toUpperCase()} ${path(m[2]!)}`);
  for (const m of matches(FUNCTION)) {
    const route = /\bRoute\s*=\s*"([^"]*)"/.exec(m[1]!)?.[1];
    if (route === undefined) continue;
    for (const v of m[1]!.replace(/\bRoute\s*=[\s\S]*/, '').matchAll(/"(\w+)"/g)) out.add(`${v[1]!.toUpperCase()} ${path('api', route)}`);
  }

  const classes = file.symbols.filter((s) => s.kind === 'class');
  const methods = file.symbols.filter((s) => s.kind === 'method' && !s.name.includes('.'));
  /** The declaration an attribute stands on: the next one below it. */
  const target = (line: number) => [...classes, ...methods].filter((s) => s.line >= line).sort((a, b) => a.line - b.line)[0];
  const routes = matches(ROUTE).map((m) => ({ on: target(lineAt(m.index)), template: m[1]! }));
  for (const m of matches(VERB)) {
    const method = target(lineAt(m.index));
    if (!method) continue;
    const owner = classes.filter((c) => c.line <= method.line && method.line <= c.endLine).at(-1);
    const prefix = routes.find((r) => r.on === owner)?.template ?? '';
    const own = m[2] ?? routes.find((r) => r.on === method)?.template ?? '';
    // a template that starts with `/` or `~/` ignores the one of the controller
    const full = /^~?\//.test(own) ? path(own.replace(/^~/, '')) : path(prefix, own);
    out.add(`${m[1]!.toUpperCase()} ${full.replace(/\[controller\]/gi, (owner?.name ?? '').replace(/Controller$/, '')).replace(/\[action\]/gi, method.name)}`);
  }
  return [...out];
}

/** Timers of Azure Functions. */
export function csharpCrons(source: string): string[] {
  const code = blank(source);
  const timers = [...source.matchAll(/\[\s*TimerTrigger\s*\(\s*"([^"]+)"/g)].filter((m) => code[m.index] === '[');
  return [...new Set(timers.map((m) => m[1]!))];
}

/**
 * C# has no file imports, so an edge means: this file names a type that the other file declares.
 * A type counts only when its namespace is visible here. An interface also leads to the classes that implement it.
 */
export async function csharpEdges(root: string, files: string[]): Promise<{ from: string; to: string }[]> {
  const scanned: { file: string; scan: CsharpFile }[] = [];
  for (const file of files.filter(isCsharp)) {
    const source = await readContainedFile(root, file).catch(() => null);
    if (source !== null) scanned.push({ file, scan: scanCsharp(source) });
  }

  type Declared = CsharpType & { file: string };
  const byName = new Map<string, Declared[]>();
  const implementers = new Map<string, Declared[]>();
  const extensions = new Map<string, Set<string>>();
  const globalUsings = new Set<string>();
  const add = <K, V>(map: Map<K, V[]>, key: K, value: V) => void (map.get(key)?.push(value) ?? map.set(key, [value]));
  for (const { file, scan } of scanned) {
    for (const u of scan.globalUsings) globalUsings.add(u);
    for (const type of scan.types) {
      const declared = { ...type, file };
      add(byName, type.name, declared);
      for (const b of type.bases) add(implementers, b, declared);
    }
    for (const e of scan.extensions) extensions.set(e, (extensions.get(e) ?? new Set()).add(file));
  }

  const edges: { from: string; to: string }[] = [];
  for (const { file, scan } of scanned) {
    const visible = new Set([...globalUsings, ...scan.usings, '']);
    for (const ns of scan.namespaces) for (let n = ns; n; n = n.slice(0, Math.max(0, n.lastIndexOf('.')))) visible.add(n);

    const targets = new Set<string>();
    for (const [name] of new Map([...scan.code.matchAll(/\b[A-Za-z_]\w*/g)].map((m) => [m[0], true]))) {
      const all = byName.get(name) ?? [];
      const seen = all.filter((d) => visible.has(d.namespace));
      // a fully qualified name needs no `using`; trust it only when there is one such type
      for (const d of seen.length > 0 ? seen : all.length === 1 ? all : []) {
        targets.add(d.file);
        if (d.kind === 'interface') for (const i of implementers.get(name) ?? []) targets.add(i.file);
      }
      const ext = extensions.get(name);
      if (ext?.size === 1) targets.add([...ext][0]!);
    }
    targets.delete(file);
    for (const to of targets) edges.push({ from: file, to });
  }
  return edges;
}
