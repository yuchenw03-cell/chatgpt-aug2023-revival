import {readdir,readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
const root=new URL('../',import.meta.url).pathname;
async function walk(dir){const out={}; for(const e of await readdir(path.join(root,dir),{withFileTypes:true})){const p=path.join(dir,e.name);if(e.isDirectory())Object.assign(out,await walk(p));else if(e.isFile())out[p]=createHash('sha256').update(await readFile(path.join(root,p))).digest('hex');}return out;}
const hashes=await walk('archives');
const target=path.join(root,'references/archive-hashes.json');
if(process.argv[2]==='record')await writeFile(target,JSON.stringify(hashes,null,2)+'\n');
else {const before=JSON.parse(await readFile(target,'utf8'));const changed=[...new Set([...Object.keys(before),...Object.keys(hashes)])].filter(k=>before[k]!==hashes[k]);if(changed.length){console.error(changed);process.exit(1);}console.log(`${Object.keys(hashes).length} archived files unchanged`);}
