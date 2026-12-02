// Public package/version metadata only; no application data is transmitted.
import {readFile,writeFile} from 'node:fs/promises';
const packages=JSON.parse(await readFile('output/docker-python-packages.json','utf8'));
const results=[]; let next=0;
async function worker(){
  while(next<packages.length){
    const p=packages[next++]; let result;
    for(let attempt=0;attempt<2;attempt++){
      try{
        const response=await fetch(`https://pypi.org/pypi/${encodeURIComponent(p.name)}/${encodeURIComponent(p.version)}/json`,{signal:AbortSignal.timeout(15000)});
        if(!response.ok)throw new Error('HTTP '+response.status);
        const data=await response.json();
        result={name:p.name,version:p.version,advisories:(data.vulnerabilities||[]).map(v=>({id:v.id,fixed_in:v.fixed_in}))};break;
      }catch(error){result={name:p.name,version:p.version,error:error.name};}
    }
    results.push(result);
  }
}
await Promise.all([worker(),worker(),worker()]);
results.sort((a,b)=>a.name.localeCompare(b.name));
await writeFile('output/docker-python-audit.json',JSON.stringify({date:new Date().toISOString(),source:'PyPI version JSON API',scope:'Python packages; excludes OS packages and is not a general security proof',results},null,2)+'\n');
console.log(JSON.stringify({packages:results.length,unchecked:results.filter(r=>r.error).map(r=>r.name),affected:results.filter(r=>r.advisories?.length).map(r=>({name:r.name,version:r.version,advisories:r.advisories.length}))}));
