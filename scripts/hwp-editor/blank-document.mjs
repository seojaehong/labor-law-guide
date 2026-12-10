import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { HwpDocument, initSync } from '@rhwp/core';

const require = createRequire(import.meta.url);

export function createBlankHwpx() {
  initSync({ module: readFileSync(require.resolve('@rhwp/core/rhwp_bg.wasm')) });
  const doc = HwpDocument.createEmpty();
  try {
    // Studio's bundled blank document includes the styles needed to save pasted text.
    doc.createBlankDocument();
    return doc.exportHwpx();
  } finally {
    doc.free();
  }
}
