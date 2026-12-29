// Offline operator for a reviewed manifest and a flat mask directory. Write only the aggregate to stdout.
import {lstatSync,openAsBlob,readFileSync,readdirSync,realpathSync} from 'node:fs';
import {isAbsolute,join,relative,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {reviewOncology,MAX_ONCOLOGY_BYTES,MAX_ONCOLOGY_PAIRS} from '../web/lib/oncology-review.mjs';

const inside = (parent,child) => {
  const path = relative(parent,child);
  return path !== '..' && !path.startsWith('..'+sep) && !isAbsolute(path);
};
const check = condition => {if (!condition) throw Error('Private input validation failed.');};

export async function localReview(folder) {
  const repo = realpathSync(fileURLToPath(new URL('../',import.meta.url)));
  check(typeof folder === 'string' && folder.length > 0);
  const given = resolve(folder), root = realpathSync(given);
  const st = lstatSync(given);
  check(!inside(repo,root) && st.isDirectory() && !st.isSymbolicLink());
  const manifest = join(root,'manifest.json');
  const stat = lstatSync(manifest);
  check(stat.isFile() && stat.size <= MAX_ONCOLOGY_BYTES);
  const text = readFileSync(manifest,'utf8');
  const names = readdirSync(root).filter(name => /\.nii(?:\.gz)?$/i.test(name));
  check(names.length <= MAX_ONCOLOGY_PAIRS * 2);
  const files = [];
  for (const name of names) {
    const path = join(root,name);
    check(lstatSync(path).isFile());
    const file = await openAsBlob(path);
    Object.defineProperty(file,'name',{value:name});
    files.push(file);
  }
  return reviewOncology(text,files);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const result = await localReview(process.argv[2]);
    process.stdout.write(JSON.stringify(result,null,2)+'\n');
  } catch {
    process.stderr.write('No report. Use a private folder outside the checkout with manifest.json and matching masks. Validate the study links, timing and digests.\n');
    process.exitCode = 1;
  }
}
