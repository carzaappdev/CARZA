// Temporary: cleans each file and says which notes are left, whole or by the four letters alone, and prints the file when any is. left.mjs <file>...
import { openAsBlob, readFileSync } from 'node:fs';
import { stripVideoLocation } from '../video-pick/strip.mjs';
const places = (b, what) => { const out = []; for (let i = b.indexOf(what); i >= 0; i = b.indexOf(what, i + 1)) out.push(i); return out; };
for (const file of process.argv.slice(2)) {
  const picked = readFileSync(file), clean = Buffer.from(await (await stripVideoLocation(await openAsBlob(file))).arrayBuffer());
  const whole = places(clean, 'NOTE made up'), letters = places(clean, 'NOTE');
  console.log(file.split('/').pop(), picked.length, '| in the original:', places(picked, 'NOTE made up').length, 'whole,', places(picked, 'NOTE').length, 'by the letters | left:', whole.length, 'whole,', letters.length, 'by the letters', letters.slice(0, 5).map((at) => `${at}: ${clean.subarray(at - 16, at + 24).toString('hex')}`).join(' | '));
  if (letters.length && process.env.PRINT) console.log(`=== file ${file.split('/').pop()}\n${picked.toString('base64').replace(/.{4000}/g, '$&\n')}\n=== end file`);
}
