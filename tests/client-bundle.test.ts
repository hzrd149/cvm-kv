import { expect, test } from 'bun:test';

// Build through the package exports, as a consumer would. Inspect every emitted
// chunk so moving an unwanted dependency behind import() cannot hide it.
const cases = [
  { subpath: '', symbol: 'createKv', allowedPackages: [] },
  { subpath: '/keyv', symbol: 'CvmKeyv', allowedPackages: ['keyv', 'hookified'] },
];

for (const { subpath, symbol, allowedPackages } of cases) {
  test(`browser import of ${symbol} excludes the standalone transport`, async () => {
    const result = await Bun.build({
      entrypoints: ['consumer.ts'],
      files: { 'consumer.ts': `export { ${symbol} } from "@hzrd149/cvm-kv${subpath}";` },
      target: 'browser',
      splitting: true,
      metafile: true,
    });
    if (!result.metafile) throw Error('Missing bundle metadata');
    const outputs = Object.values(result.metafile.outputs);
    expect(outputs.flatMap(output => output.exports)).toContain(symbol);
    for (const output of outputs) {
      expect(output.imports).toEqual([]);
      for (const path of Object.keys(output.inputs)) {
        if (path === 'consumer.ts' || path === 'client/src/index.ts') continue;
        if (subpath === '/keyv' && path === 'client/src/keyv.ts') continue;
        const dependency = path.match(/.*node_modules\/([^/]+)/)?.[1] ?? path;
        expect(allowedPackages, path).toContain(dependency);
      }
    }
    for (const artifact of result.outputs) {
      expect(await artifact.text()).not.toMatch(/\b(?:WebSocket|XMLHttpRequest|localStorage|sessionStorage|indexedDB)\b|\bfetch\s*\(/);
    }
  });
}
