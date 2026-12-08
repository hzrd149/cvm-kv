import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { nip5aManifest } from '@napplet/vite-plugin';
import { domains, OPTIONAL_NAPS, REQUIRED_NAPS } from './src/naps.js';

/**
 * Rolldown deprecated `output.inlineDynamicImports` for `codeSplitting: false`
 * and warns on every build; `@napplet/vite-plugin` still sets the old option.
 * Remove this once the plugin sets `codeSplitting` itself.
 */
function codeSplittingOption(): Plugin {
  return {
    name: 'code-splitting-option',
    enforce: 'post',
    outputOptions(options) {
      const { inlineDynamicImports, ...rest } = options as typeof options & { inlineDynamicImports?: boolean };
      if (inlineDynamicImports === undefined) return null;
      return inlineDynamicImports ? { ...rest, codeSplitting: false } : rest;
    },
  };
}

export default defineConfig({
  server: { cors: { origin: '*' } },
  build: {
    // Vite's module-preload polyfill calls `fetch`; one inlined entry needs no
    // preload graph, and NIP-5D napplet code has no ambient network authority.
    modulePreload: { polyfill: false },
  },
  plugins: [
    react(),
    codeSplittingOption(),
    // One self-contained `/index.html` for NIP-5D `srcdoc` loading, content-addressed with the NIP-5A tag/hash schema.
    nip5aManifest({
      nappletType: 'napplet-cvm-kv',
      title: 'KV Inspector',
      description: 'Inspect and manage your cvm-kv store over ContextVM',
      // src/naps.ts also drives the notice shown in shells that lack a required domain.
      requires: domains(REQUIRED_NAPS),
      optional: domains(OPTIONAL_NAPS),
      artifactMode: 'single-file',
    }),
  ],
});
