import { readFileSync, realpathSync } from 'node:fs';
import { Session } from 'node:inspector';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { isAbsolute, join, normalize, relative } from 'node:path';

// The child is forked with its own worktree as cwd. Resolve every product import,
// project alias and installed dependency from that tree, including in self-comparison.
async function connect() {
  const root = realpathSync(process.cwd());
  const entry = join(root, 'package.json');
  const localRequire = createRequire(entry);
  const { createJiti } = localRequire('jiti');
  const load = createJiti(entry, { alias: { '@': join(root, 'src') }, fsCache: false, tryNative: false });
  const modules = {};
  const files = {
    registry: './tools/k-labor/groups/docs.mjs',
    rewrite: './tools/k-labor/lib/prose/preserve.mjs',
    norms: './tools/k-labor/lib/prose/toego.mjs',
    comma: './tools/k-labor/lib/prose/norms.mjs',
    check: './tools/k-labor/lib/prose/check.mjs',
    generic: './tools/k-labor/lib/prose/generic-pack.json',
    mdHwpx: '@/lib/md-hwpx',
  };
  for (const [name, specifier] of Object.entries(files)) {
    const actual = realpathSync(load.resolve(specifier));
    const subpath = relative(root, actual);
    if (isAbsolute(subpath) || subpath.startsWith('..')) throw new Error(`Module outside ${root}: ${actual}`);
    modules[name] = actual;
  }
  // Async Jiti modules need not appear in require.cache. Observe the compiled
  // scripts in this child while importing the public registry.
  const session = new Session();
  const loaded = new Set();
  session.connect();
  session.on('Debugger.scriptParsed', ({ params: { url } }) => {
    if (url.startsWith('file:')) loaded.add(normalize(fileURLToPath(url)));
    else if (isAbsolute(url)) loaded.add(normalize(url));
  });
  let registerDocs;
  try {
    await new Promise((accept, reject) => session.post('Debugger.enable', error => error ? reject(error) : accept()));
    ({ registerDocs } = await load.import(modules.registry));
  } finally {
    session.disconnect();
  }
  for (const [name, file] of Object.entries(modules)) {
    if (name !== 'generic' && !loaded.has(file) && !load.cache[file]) {
      throw new Error('Registry did not load ' + file + '; observed project scripts: ' +
        [...loaded].filter(p => p.startsWith(root) && !p.includes('node_modules')).slice(0,25).join(', '));
    }
  }
  const { GENERIC_PACK } = await load.import(modules.check);
  const generic = JSON.parse(readFileSync(modules.generic, 'utf8'));
  if (JSON.stringify(generic) !== JSON.stringify(GENERIC_PACK)) throw new Error('Generic pack mismatch');
  const { rewriteResult } = await load.import(modules.rewrite);
  const { normsResult } = await load.import(modules.norms);
  const engine = new Map([['check_rewrite', rewriteResult], ['check_norms', normsResult]]);
  const { McpServer } = localRequire('@modelcontextprotocol/sdk/server/mcp.js');
  const { Client } = localRequire('@modelcontextprotocol/sdk/client/index.js');
  const { InMemoryTransport } = localRequire('@modelcontextprotocol/sdk/inMemory.js');
  const server = new McpServer({ name: 'k-labor', version: 'gate' });
  registerDocs(server);
  const client = new Client({ name: 'toego-gate', version: '1' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  const docsRequire = createRequire(modules.registry);
  const provenance = {
    root, pid: process.pid, node: process.version, modules,
    loader: realpathSync(localRequire.resolve('jiti')), zod: realpathSync(docsRequire.resolve('zod')),
    transport: 'MCP InMemoryTransport', fsCache: false, tryNative: false,
  };
  return {
    provenance,
    async batch(rows) {
      const data = [];
      for (const { tool, args } of rows) {
        const check = engine.get(tool);
        if (!check) throw new Error(`Unexpected gate tool: ${tool}`);
        const response = await client.callTool({ name: tool, arguments: args });
        if (response.isError || response.content?.length !== 1 || response.content[0].type !== 'text') {
          throw new Error(`Unexpected public response from ${tool}: ${JSON.stringify(response)}`);
        }
        const body = check(args);
        if (body.ok !== true) throw new Error(`Engine did not complete ${tool}: ${JSON.stringify(body)}`);
        const wire = response.content[0].text;
        if (wire !== JSON.stringify(body, null, 2)) throw new Error(`Public/engine serialization mismatch for ${tool}`);
        data.push(JSON.parse(wire));
      }
      return data;
    },
    async close() {
      await client.close();
      await server.close();
    },
  };
}

let connection;
process.on('message', async ({ id, method, rows }) => {
  try {
    let result;
    switch (method) {
      case 'init': connection = await connect(); result = connection.provenance; break;
      case 'batch': result = await connection.batch(rows); break;
      case 'close': await connection.close(); break;
      default: throw new Error(`Unknown runtime method ${method}`);
    }
    process.send({ id, result });
  } catch (error) {
    process.send({ id, error: error.stack ?? String(error) });
  }
});
