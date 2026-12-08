import { expect, test } from 'bun:test';

// Build through the package exports, as a consumer would. Inspect every emitted
// chunk so moving an unwanted dependency behind import() cannot hide it.
const cases = [
  { subpath: '', symbol: 'createKv', allowedPackages: [], files: [] },
  { subpath: '/keyv', symbol: 'CvmKeyv', allowedPackages: ['keyv', 'hookified'], files: ['client/src/keyv.ts'] },
  // The schema hash function only: canonical JSON and SHA-256, no ContextVM transport.
  {
    subpath: '/napplet', symbol: 'nappletConnect', allowedPackages: ['canonicalize', '@noble/hashes', 'common-schema.js'],
    files: ['client/src/napplet.ts', 'spec/protocol.ts', 'spec/v1/tool-hashes.json'],
  },
];

for (const { subpath, symbol, allowedPackages, files } of cases) {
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
        if (path === 'consumer.ts' || path === 'client/src/index.ts' || files.includes(path)) continue;
        const dependency = path.endsWith('/@contextvm/sdk/dist/esm/core/utils/common-schema.js') ? 'common-schema.js'
          : path.match(/.*node_modules\/((?:@[^/]+\/)?[^/]+)/)?.[1] ?? path;
        expect(allowedPackages, path).toContain(dependency);
      }
    }
    for (const artifact of result.outputs) {
      expect(await artifact.text()).not.toMatch(/\b(?:WebSocket|XMLHttpRequest|localStorage|sessionStorage|indexedDB)\b|\bfetch\s*\(/);
    }
  });
}
