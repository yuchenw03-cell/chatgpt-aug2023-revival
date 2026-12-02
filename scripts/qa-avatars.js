async (page) => {
  const hashes = {"gpt35": "9f0144a12d07472765bccf8ff35cc3858d1926cc7078bfaecd8b48e5aaa7a465", "gpt4": "82780888645a658c7569b53936d101d5733c073c2e8c3792eff74c93bde0a9f9", "code": "bb0191718349a966a5a93c1132866a4d901dea11d442926c70830e5eb4f4267c"};
  const variants = [
    {id:'gpt35',model:'gpt35',mode:'default',label:'GPT-3.5',hash:hashes.gpt35},
    {id:'gpt4',model:'gpt4',mode:'default',label:'GPT-4',hash:hashes.gpt4},
    {id:'code',model:'gpt4',mode:'code',label:'GPT-4 Code Interpreter',hash:hashes.code},
    {id:'plugins',model:'gpt4',mode:'plugins',label:'GPT-4',hash:hashes.gpt4}
  ];
  // Only the isolated browser receives these view fixtures. No chat is created,
  // modified or deleted on the server; no model or Python execution is simulated.
  const chats=variants.map(v=>({...v,title:'Avatar preview '+v.id,plugins:[],created:Date.now(),updated:Date.now(),backend:'UI preview only',messages:[{id:'preview-'+v.id,role:'assistant',text:'头像显示预览（仅验证界面）。',status:'completed'}]}));
  await page.route('**/api/chats',r=>r.request().method()==='GET'?r.fulfill({json:chats}):r.continue());
  await page.route('**/api/chats/*',r=>{
    const chat=chats.find(c=>r.request().url().endsWith('/'+c.id));
    return chat?r.fulfill({json:chat}):r.continue();
  });
  await page.setViewportSize({width:1440,height:900});
  await page.reload();
  const checks=[];
  for(const v of variants){
    await page.getByRole('navigation').getByRole('button',{name:'Avatar preview '+v.id,exact:true}).click();
    const img=page.getByRole('img',{name:v.label+' avatar',exact:true});
    await img.evaluate(i=>i.decode());
    const actual=await img.evaluate(async i=>{
      const src=i.src;
      const bytes=src.startsWith('data:')?Uint8Array.from(atob(src.split(',')[1]),c=>c.charCodeAt(0)) : new Uint8Array(await(await fetch(src)).arrayBuffer());
      const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(b=>b.toString(16).padStart(2,'0')).join('');
      const bounds=i.getBoundingClientRect();return {hash,width:bounds.width,height:bounds.height};
    });
    if(actual.hash!==v.hash||actual.width!==30||actual.height!==30)throw new Error('Incorrect avatar for '+v.id+': '+JSON.stringify(actual));
    checks.push(v.id+' uses exact supplied image at 30×30');
    if(v.id!=='plugins')await page.screenshot({path:'output/playwright/avatar-'+v.id+'-desktop.png'});
  }
  await page.setViewportSize({width:390,height:844});
  const img=page.getByRole('img',{name:'GPT-4 avatar',exact:true});
  const mobile=await img.boundingBox();
  if(!mobile||mobile.width!==28||mobile.height!==28)throw new Error('Incorrect mobile size');
  if(!await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))throw new Error('Mobile overflow');
  checks.push('mobile avatar 28×28 with no horizontal overflow');
  await page.screenshot({path:'output/playwright/avatar-mobile.png'});
  return {scope:'UI-only avatar validation; no provider calls or server history edits',checks};
}
