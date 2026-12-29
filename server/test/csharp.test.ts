import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { csharpCrons, csharpEdges, csharpEndpoints, csharpReferences, isGeneratedCsharp, scanCsharp } from '../src/adapters/csharp/index.js';
import { isIndexable, parseInvocationHeads } from '../src/adapters/astgrep/index.js';

const SERVICE = `using Shop.Core;
namespace Shop.Services
{
    // public class Ghost { }
    [Obsolete("use } the other")]
    public class OrderService : ServiceBase<Order>, IOrderService
    {
        private readonly IClock _clock;
        public OrderService(IClock clock) { _clock = clock; }

        public async Task<(int Id, string Name)> PlaceAsync(Order order, int[] ids = null)
        {
            var text = $"Fake({order.Id})";
            Validate(order);
            return await Save<Order>(order);
        }

        private static void Validate(Order o) => Guard.NotNull(o);
        public string Title { get; set; }
    }
    public record Order(int Id);
    public interface IOrderService { Task<(int Id, string Name)> PlaceAsync(Order order, int[] ids = null); }
}`;

describe('scanCsharp', () => {
  it('finds types and methods with their lines, and leaves out comments, constructors and properties', () => {
    const symbols = scanCsharp(SERVICE).symbols.filter((s) => !s.name.includes('.'));
    // expected: only real declarations; a method of an interface belongs to the class behind it
    expect(symbols.map((s) => `${s.kind} ${s.name} ${s.line}-${s.endLine} ${s.exported}`)).toEqual([
      'class OrderService 6-20 true',
      'method PlaceAsync 11-16 true',
      'method Validate 18-18 false',
      'class Order 21-21 true',
      'interface IOrderService 22-22 true',
    ]);
  });

  it('reads the base list without generic arguments', () => {
    // expected: names only, so that an interface leads to its class
    expect(scanCsharp(SERVICE).types[0]).toMatchObject({ name: 'OrderService', namespace: 'Shop.Services', bases: ['ServiceBase', 'IOrderService'] });
  });

  it('reads a file-scoped namespace', () => {
    // expected: every type of the file is in it
    expect(scanCsharp('namespace A.B;\npublic enum Kind { One }').types).toEqual([{ name: 'Kind', namespace: 'A.B', kind: 'enum', bases: [] }]);
  });
});

describe('csharpReferences', () => {
  const at = (name: string) => csharpReferences(SERVICE).filter((r) => r.toSymbol === name).map((r) => r.line);

  it('finds calls, generic calls and named types, not declarations or text of strings', () => {
    // expected: the call, not the declaration on line 18
    expect(at('Validate')).toEqual([14]);
    expect(at('Save')).toEqual([15]);
    // expected: the field and the constructor parameter
    expect(at('IClock')).toEqual([8, 9]);
    // expected: a word inside a string is no call
    expect(at('Fake')).toEqual([]);
    // expected: the member of the interface is a declaration
    expect(at('PlaceAsync')).toEqual([]);
  });

  it('gives the missing-function check nothing, it knows only TypeScript', () => {
    // expected: no C# call is reported as an unknown function
    expect(parseInvocationHeads('a.cs', SERVICE)).toEqual([]);
  });
});

describe('csharpEndpoints', () => {
  it('joins the route of the controller with the one of the action', () => {
    const src = `[Route("api/[controller]")]
public class TagsController : ControllerBase
{
    // [HttpGet("old")]
    [HttpPut("{id}")]
    [Authorize(Policy = "x")]
    public IActionResult Put(int id) { return Ok(); }
    [HttpDelete, Route("all")]
    public IActionResult Clear() { return Ok(); }
    [HttpPost("/hook")]
    public IActionResult Hook() { return Ok(); }
    [HttpGet]
    public IActionResult List() { return Ok(); }
}`;
    // expected: a commented attribute is no endpoint, a leading slash ignores the controller route
    expect(csharpEndpoints(src)).toEqual(['PUT /api/Tags/{id}', 'DELETE /api/Tags/all', 'POST /hook', 'GET /api/Tags']);
  });

  it('reads minimal APIs and Azure Functions', () => {
    // expected: one endpoint per verb
    expect(csharpEndpoints('app.MapGet("/items/{id}", (int id) => id);')).toEqual(['GET /items/{id}']);
    expect(csharpEndpoints('public class F { public void Run([HttpTrigger(AuthorizationLevel.Function, "get", "post", Route = "sync")] HttpRequest r) { } }')).toEqual(['GET /api/sync', 'POST /api/sync']);
    // expected: the schedule of a timer
    expect(csharpCrons('public void Run([TimerTrigger("0 0 3 * * *")] TimerInfo t) { }')).toEqual(['0 0 3 * * *']);
    // expected: a commented timer does not run
    expect(csharpCrons('// public void Run([TimerTrigger("0 0 3 * * *")] TimerInfo t) { }')).toEqual([]);
  });
});

describe('csharpEdges', () => {
  let root = '';
  afterEach(() => rm(root, { recursive: true, force: true }));

  it('links a file to the class behind an interface, and only to types it can see', async () => {
    root = await mkdtemp(join(tmpdir(), 'cs-'));
    const files: Record<string, string> = {
      'Core/IFoo.cs': 'namespace Core; public interface IFoo { void Go(); }',
      'Impl/Foo.cs': 'using Core; namespace Impl; public class Foo : IFoo { public void Go() { } }',
      'Web/Home.cs': 'using Core; namespace Web; public class Home { private readonly IFoo _foo; private Item _item; void X() { _foo.Go(); "a".Loud(); } }',
      'Web/Item.cs': 'namespace Web; public class Item { }',
      'Other/Item.cs': 'namespace Other; public class Item { }',
      'Text/Ext.cs': 'namespace Text; public static class Ext { public static string Loud(this string s) => s; }',
    };
    for (const [path, text] of Object.entries(files)) {
      await mkdir(dirname(join(root, path)), { recursive: true });
      await writeFile(join(root, path), text);
    }
    const edges = await csharpEdges(root, Object.keys(files));
    // expected: the class behind IFoo, the Item of the same namespace, the extension method; never Other/Item.cs
    expect(edges.filter((e) => e.from === 'Web/Home.cs').map((e) => e.to).sort()).toEqual(['Core/IFoo.cs', 'Impl/Foo.cs', 'Text/Ext.cs', 'Web/Item.cs']);
  });
});

it('leaves generated files out', () => {
  // expected: EF and source generator output is not indexed
  expect(['20260101_Add.Designer.cs', 'A.g.cs', 'AppDbModelSnapshot.cs'].every(isGeneratedCsharp)).toBe(true);
  expect(isGeneratedCsharp('Designer.cs')).toBe(false);
  // expected: an update of the index skips them too, not only the first run
  expect([isIndexable('A.Designer.cs'), isIndexable('A.cs'), isIndexable('a.ts')]).toEqual([false, true, true]);
});
