/**
 * Call devdigest-mcp over stdio, the same way Claude Code does.
 *   pnpm call                       → list tools with their annotations
 *   pnpm call <tool> '<json args>'  → call one tool, print the result
 * The DevDigest API must be running.
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const [tool, rawArgs] = process.argv.slice(2);
const client = new Client({ name: 'devdigest-call', version: '0.1.0' });
await client.connect(
  new StdioClientTransport({ command: 'npx', args: ['tsx', 'src/index.ts'], stderr: 'inherit' }),
);

if (!tool) {
  console.log('instructions:', client.getInstructions());
  for (const t of (await client.listTools()).tools) {
    const args = Object.keys((t.inputSchema.properties as object) ?? {}).join(', ');
    console.log(`- ${t.name}(${args}) readOnly=${t.annotations?.readOnlyHint} :: ${t.description}`);
  }
} else {
  const res = await client.callTool(
    { name: tool, arguments: rawArgs ? JSON.parse(rawArgs) : {} },
    undefined,
    { timeout: 180_000 },
  );
  console.log(res.isError ? 'ERROR:' : 'OK:', (res.content as { text: string }[])[0]?.text);
}
await client.close();
