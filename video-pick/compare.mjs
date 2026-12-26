// Temporary: cleans each picked file here as well and compares it with what the browser sent. compare.mjs <stored>
import { openAsBlob } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { stripVideoLocation } from './strip.mjs';
const stored = process.argv[2];
for (const name of (await readdir(stored)).filter((n) => n.startsWith('picked-'))) {
  const here = Buffer.from(await (await stripVideoLocation(await openAsBlob(`${stored}/${name}`))).arrayBuffer());
  const sent = await readFile(`${stored}/${name.replace('picked-', 'clean-')}`);
  console.log(name, here.length, 'sent as it should be:', here.equals(sent), '| made-up notes left:', sent.includes('NOTE'), '| records left:', sent.includes('GPS5'), '| in the original:', (await readFile(`${stored}/${name}`)).includes(name.includes('hero') ? 'GPS5' : 'NOTE'));
}
