import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const publicRoot = path.join(root, 'public', 'assets', 'tesseract');
const coreSource = path.join(root, 'node_modules', 'tesseract.js-core');
const languageSource = path.join(root, 'node_modules', '@tesseract.js-data', 'por', '4.0.0_best_int', 'por.traineddata.gz');
await fs.mkdir(path.join(publicRoot, 'lang'), { recursive: true });
for (const name of ['worker.min.js', 'tesseract-core-lstm.js', 'tesseract-core-lstm.wasm']) {
  const source = name === 'worker.min.js'
    ? path.join(root, 'node_modules', 'tesseract.js', 'dist', name)
    : path.join(coreSource, name);
  await fs.copyFile(source, path.join(publicRoot, name));
}
await fs.copyFile(languageSource, path.join(publicRoot, 'lang', 'por.traineddata.gz'));
