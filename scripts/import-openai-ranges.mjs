#!/usr/bin/env node
// Update the crawler block list from files you saved yourself.
//
//   npm run import:ranges -- <folder>
//
// The folder must hold gptbot.json, chatgpt-user.json and searchbot.json. Nothing in Cerebro OS
// contacts OpenAI, so this script reads local files only. On any error it changes nothing.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { rangesFromFiles, validateRanges } from '../server/bot-policy.mjs';
import { ROOT, renderAll, writeAll } from './gen-host-configs.mjs';

const folder = process.argv[2];
let ranges;
try {
  if (!folder) throw new Error('give the folder that holds the saved range files');
  ranges = validateRanges(rangesFromFiles(name => readFileSync(path.join(folder, name), 'utf8')));
} catch (err) {
  console.error(`import:ranges failed, no files changed: ${err?.message ?? err}`);
  process.exit(1);
}
writeFileSync(path.join(ROOT, 'server/openai-ranges.json'), JSON.stringify(ranges, null, 1) + '\n');
writeAll(renderAll(ranges));
for (const [bot, v] of Object.entries(ranges.bots)) console.log(`${bot}: ${v.prefixes.length} prefixes`);
