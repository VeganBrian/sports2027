import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const legacy = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const images = [...legacy.matchAll(/data:image\/[^;,]+;base64,([A-Za-z0-9+/=]+)/g)];
const originals = [
  ['orange.png', 'e972b0e38a18467ec0f885ed8ffe3fc4e8d276d96ab84100a1a8eab89e95b91f'],
  ['green.png', '4a9db35463a14ab25015256f37274ace42b9347b1a059aa77b256a5b6a948fce'],
  ['logo.jpg', 'cb00bcc52243905ec57bb2f688bd89cc1951f20a5fa6a06bdf0677ee2160f406'],
  ['banner.jpg', '1439cd22c8762dc7eacbac6606ea8d1b9e5e02807406a59d0296be004bce7fb3']
];
const assets = new URL('../v2/assets/', import.meta.url);
mkdirSync(assets, { recursive: true });
for (const [index, [name, sha]] of originals.entries()) {
  const bytes = Buffer.from(images[index]?.[1] ?? '', 'base64');
  if (createHash('sha256').update(bytes).digest('hex') !== sha) {
    throw new Error('Original asset verification failed: ' + name);
  }
  writeFileSync(new URL(name, assets), bytes);
}
