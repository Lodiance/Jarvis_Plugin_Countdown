// The countdown days, in one JSON file under DATA_DIR. A file from 0.1.0 also has a `timezone`: no longer read, but kept
// as it is, so that going back to 0.1.0 still finds it.
import fs from 'node:fs';
import path from 'node:path';

const FILE = path.join(process.env.DATA_DIR, 'countdown.json');

// Only a missing file means "nothing yet". A file that cannot be read must stop us: treating it as empty would let the
// next save overwrite everything in it.
export function load() {
  let text;
  try { text = fs.readFileSync(FILE, 'utf8'); } catch (e) {
    if (e.code === 'ENOENT') return { next: 1, days: [] };
    throw new Error('讀不到倒數日的資料，請再試一次');
  }
  try {
    const data = JSON.parse(text);
    if (Array.isArray(data.days) && Number.isInteger(data.next)) return data;
  } catch {}
  throw new Error('倒數日的資料檔壞了。為了不蓋掉原本的內容，先不做任何修改');
}

// Written aside and then renamed, so being stopped half way never leaves half a file.
export function save(data) {
  const tmp = `${FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, FILE);
}
