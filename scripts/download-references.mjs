import {mkdir,access,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import path from 'node:path';
import sources from '../references/sources.json' with {type:'json'};
const root=new URL('../',import.meta.url).pathname;
for(const repo of sources.repositories){
 const dest=path.join(root,'archives',repo.directory);
 let exists=false;try{await access(dest);exists=true;}catch{}
 if(exists){console.log(`Preserved existing ${repo.directory}; no files overwritten`);continue;}
 const temp=await mkdtemp(path.join(tmpdir(),'revival-reference-'));
 try{const url=`https://codeload.github.com/${repo.repository}/tar.gz/${repo.commit}`;const r=await fetch(url,{signal:AbortSignal.timeout(60000)});if(!r.ok)throw new Error(`Download failed (${r.status}): ${repo.repository}`);const tar=path.join(temp,'source.tar.gz');await writeFile(tar,Buffer.from(await r.arrayBuffer()));await mkdir(dest,{recursive:true});execFileSync('tar',['-xzf',tar,'-C',dest,'--strip-components=1']);console.log(`${repo.directory}: ${repo.commit}`);}
 finally{await rm(temp,{recursive:true,force:true});}
}
