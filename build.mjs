import { mkdir, readFile, writeFile } from 'node:fs/promises';
const page = await readFile(new URL('./src/page.html',import.meta.url),'utf8');
await mkdir(new URL('./dist/',import.meta.url),{recursive:true});
await writeFile(new URL('./dist/page.mjs',import.meta.url),'export const page = ' + JSON.stringify(page) + ';\n');
