// Opt-in, billable real-provider verification. Never called by npm test.
import OpenAI from 'openai';
if(!process.env.OPENAI_API_KEY){console.error('NOT RUN: configure OPENAI_API_KEY in the server .env. No execution claimed.');process.exit(2);}
const client=new OpenAI({apiKey:process.env.OPENAI_API_KEY,baseURL:process.env.OPENAI_BASE_URL||'https://api.openai.com/v1',maxRetries:0,timeout:120000});
let container;const responses=[];
try{
 const chat=await client.responses.create({model:process.env.MODEL_GPT35||'gpt-4.1-mini',input:'Reply with exactly LIVE_CHAT_OK',max_output_tokens:50});responses.push(chat.id);if(!chat.output_text.includes('LIVE_CHAT_OK'))throw new Error('Chat check did not match');
 const first=await client.responses.create({model:process.env.MODEL_CODE||'gpt-4.1',tools:[{type:'code_interpreter',container:{type:'auto'}}],tool_choice:'required',input:'Use Python to set revival_probe=6*7, print(revival_probe), then create /mnt/data/revival_probe.txt containing exactly LIVE_PYTHON_42 and link the file.',include:['code_interpreter_call.outputs']});responses.push(first.id);
 const calls=first.output.filter(x=>x.type==='code_interpreter_call');if(!calls.some(c=>c.status==='completed'))throw new Error('No completed Python tool call');container=calls[0].container_id;
 const logs=calls.flatMap(c=>(c.outputs||[]).filter(o=>o.type==='logs').map(o=>o.logs)).join('\n');if(!logs.includes('42'))throw new Error('Python output missing 42');
 const second=await client.responses.create({model:process.env.MODEL_CODE||'gpt-4.1',previous_response_id:first.id,tools:[{type:'code_interpreter',container}],tool_choice:'required',input:'Use Python to print(revival_probe + 1).',include:['code_interpreter_call.outputs']});responses.push(second.id);
 const more=second.output.filter(x=>x.type==='code_interpreter_call');if(!more.flatMap(c=>(c.outputs||[]).filter(o=>o.type==='logs').map(o=>o.logs)).join('\n').includes('43'))throw new Error('Python multi-turn state check failed');
 const all=[];for await(const f of client.containers.files.list(container))all.push(f);const probe=all.find(f=>f.path.endsWith('/revival_probe.txt'));if(!probe)throw new Error('Generated probe file missing');const result=await client.containers.files.content.retrieve(probe.id,{container_id:container});if((await result.text()).trim()!=='LIVE_PYTHON_42')throw new Error('Downloaded file content mismatch');
 console.log('PASS: real provider chat, real Python output, multi-turn variable state, generated file download. Browser uploads/charts/expiry still require separate live acceptance.');
}finally{if(container)await client.containers.delete(container).catch(()=>{});for(const id of responses)await client.responses.delete(id).catch(()=>{});}
