import { execFileSync } from 'node:child_process';
import { relative, resolve, sep } from 'node:path';
import JSZip from 'jszip';
import { createServer } from 'vite';

type Catalog = { groups: Record<string, string[]>; remote: string[] };

export async function publishedCatalog(): Promise<Catalog> {
  const tags = execFileSync('git', ['tag', '--list', 'k-labor-v*', '--sort=-version:refname'], { encoding: 'utf8' });
  const tag = tags.split(/\r?\n/).find((name) => /^k-labor-v\d+\.\d+\.\d+$/.test(name));
  if (!tag) throw new Error('Fetch the published k-labor release tags before running the guide tests.');
  const pkg = 'tools/k-labor';
  const zip = await JSZip.loadAsync(execFileSync('git', ['archive', '--format=zip', tag, pkg], { maxBuffer: 32 << 20 }));
  const server = await createServer({
    configFile: false,
    envDir: false,
    optimizeDeps: { noDiscovery: true, include: [] },
    resolve: { alias: { '@': resolve('src') } },
    server: { middlewareMode: true, watch: null, ws: false },
    plugins: [{
      name: 'published-k-labor',
      enforce: 'pre',
      async load(id) {
        const path = relative(process.cwd(), id).split(sep).join('/');
        if (!path.startsWith(pkg + '/')) return null;
        const file = zip.file(path);
        if (!file) throw new Error(tag + ' is missing ' + path);
        const source = await file.async('string');
        if (path !== pkg + '/server.mjs') return source;
        // Keep the tagged CLI registry, without starting its stdio transport.
        const cli = source.indexOf('const argv = process.argv.slice(2)');
        if (cli < 0) throw new Error('Could not locate the CLI entry point in ' + tag);
        return source.slice(0, cli) + [
          "import { registerRemote } from './remote.mjs';",
          'function names(register) {',
          '  const result = [];',
          '  register({ registerTool(name) { result.push(name); } });',
          '  return result;',
          '}',
          'export const groups = Object.fromEntries(Object.entries(GROUPS).map(([name, group]) => [name, names(group.register)]));',
          'export const remote = names(registerRemote);',
        ].join('\n');
      },
    }],
  });
  try {
    const { groups, remote } = await server.ssrLoadModule('/' + pkg + '/server.mjs');
    return { groups, remote };
  } finally {
    await server.close();
  }
}
