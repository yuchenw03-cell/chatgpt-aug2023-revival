// Explicit real-provider + real-Docker acceptance probe. Creates its own session.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
const origin = (process.env.APP_ORIGIN || 'http://127.0.0.1:3083').split(',')[0].trim();
const bootstrap = await fetch(origin+'/api/bootstrap');
const boot = await bootstrap.json();
assert.equal(boot.codeExecutor,'docker'); assert.equal(boot.configured,true);
const cookie = bootstrap.headers.get('set-cookie').split(';')[0];
const headers = {'X-Revival-CSRF':boot.csrf,Cookie:cookie};
const request = async (url,body,method='POST') => {
  const response=await fetch(origin+'/api'+url,{method,headers:{...headers,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
  assert.ok(response.ok,`HTTP ${response.status}: ${(await response.clone().text()).slice(0,400)}`); return response;
};
let chat=await (await request('/chats',{model:'gpt4',mode:'code',plugins:[]})).json();
const chatId=chat.id;
try {
  const form=new FormData(); form.append('file',new Blob(['label,value\na,2\nb,3\nc,5\n'],{type:'text/csv'}),'docker-acceptance.csv');
  const response=await fetch(origin+`/api/chats/${chatId}/files`,{method:'POST',headers,body:form});
  assert.equal(response.status,201,await response.clone().text()); const file=await response.json();
  const send = async(text,files=[])=>{
    const stream=await request(`/chats/${chatId}/messages`,{text,files});
    const raw=await stream.text();
    const last=raw.split('\n\n').findLast(s=>s.startsWith('event: done\n'));
    assert.ok(last,raw.slice(-1000)); chat=JSON.parse(last.split('\ndata: ')[1]);
    const answer=chat.messages.at(-1); assert.equal(answer.status,'completed',answer.error); return answer;
  };
  const first=await send('请实际调用 python 工具读取所附 CSV，将 value 列和保存到 Python 变量 total，打印 SUM 和结果；生成 result.csv，并用 matplotlib 保存 chart.png。必须实际执行，然后提供两个文件下载链接。不要安装包。',[file.id]);
  assert.ok(first.work.some(w=>w.kind==='python'&&w.status==='completed'&&/\b10\b/.test(w.outputs.join('\n'))));
  const csv=first.artifacts.find(a=>a.name==='result.csv'), image=first.artifacts.find(a=>a.name==='chart.png'); assert.ok(csv); assert.ok(image);
  const csvResponse=await fetch(origin+'/api/files/'+csv.id,{headers}); assert.equal(csvResponse.status,200); const csvBytes=await csvResponse.text(); assert.match(csvBytes,/value/);
  const png=Buffer.from(await(await fetch(origin+'/api/files/'+image.id,{headers})).arrayBuffer()); assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  const second=await send('请实际调用 python，直接使用上一轮内存变量 total，执行 print("STATE", total + 7)，不要重新读文件。');
  assert.ok(second.work.some(w=>w.kind==='python'&&w.outputs.join('\n').includes('STATE 17')));
  const third=await send('错误展示验收：请实际调用 python，只执行 1 / 0，不要捕获异常，也不要修复，然后说明真实错误。');
  assert.ok(third.work.some(w=>w.status==='failed'&&w.outputs.join('\n').includes('ZeroDivisionError')));
  const outsider=await fetch(origin+'/api/files/'+csv.id); assert.equal(outsider.status,404);
  const preReset=chat.containerId;
  await request(`/chats/${chatId}/reset`,{});
  const fourth=await send('请实际调用 python，首先打印 print("OLD_VARIABLE", "total" in globals())，然后读取仍可用的原 CSV，打印 RESTORED_SUM 和 value 列总和。不要重新创建 total 变量。');
  const restored=fourth.work.map(w=>w.outputs.join('\n')).join('\n'); assert.match(restored,/OLD_VARIABLE False/); assert.match(restored,/RESTORED_SUM 10/); assert.notEqual(chat.containerId,preReset);
  await request(`/chats/${chatId}`,{title:'Docker 实测：CSV、图表与多轮变量'},'PATCH');
  await mkdir('output/playwright/.auth',{recursive:true,mode:0o700});
  await writeFile('output/playwright/.auth/docker-live.json',JSON.stringify({cookie,csrf:boot.csrf,chatId}),{mode:0o600});
  await writeFile('output/docker-gateway-live.json',JSON.stringify({date:new Date().toISOString(),origin,model:chat.backend,executor:chat.codeExecutor,uploadStatus:201,realPython:true,firstSum:10,multiTurn:17,csvDownload:true,pngSignatureVerified:true,traceback:true,foreignOwnerDownloadStatus:404,resetRestoresUpload:true,resetLosesVariables:true,chatId,browserEvidenceSession:'private; excluded from source archive'},null,2)+'\n');
  console.log('PASS: gateway function calls + local Docker; upload, SUM 10, STATE 17, PNG/CSV, traceback, ownership and reset recovery.');
} catch(error) {
  await request(`/chats/${chatId}`,undefined,'DELETE').catch(()=>{});
  throw error;
}
