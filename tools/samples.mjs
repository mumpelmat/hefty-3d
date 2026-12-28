// The sample models of the test suite, for the capture tools: the app itself
// brings none. `openSample` drops one onto the page, the app's own
// drag-and-drop path.
import { readFileSync } from 'fs';
import { basename } from 'path';
import { fileURLToPath } from 'url';

const at = name => fileURLToPath(new URL(`../app/e2e/fixtures/samples/${name}`, import.meta.url));
const SAMPLES = { 'Café Table': at('cafe-table.hew'), 'Wall Clock': at('wall-clock.hew') };

export async function openSample(page, sample) {
  const path = SAMPLES[sample];
  if (path === undefined) throw new Error(`no sample named ${sample}`);
  const file = await page.evaluateHandle(([b64, name]) => {
    const dt = new DataTransfer();
    dt.items.add(new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], name));
    return dt;
  }, [readFileSync(path).toString('base64'), basename(path)]);
  // The drop handler lives on the viewport container, not <main>.
  await page.dispatchEvent('main > div:nth-child(2) > div:nth-child(2)', 'drop', { dataTransfer: file });
  await page.waitForTimeout(3500);   // read, tessellate, frame
}
