async (page) => {
  await page.route('**/api/models', route=>route.fulfill({contentType:'application/json',body:JSON.stringify([{id:'gpt-3.5-turbo',name:'GPT-3.5',maxLength:12000,tokenLimit:4000},{id:'gpt-4',name:'GPT-4',maxLength:24000,tokenLimit:8000}])}));
  await page.setViewportSize({width:1440,height:900});
  await page.reload();
  await page.getByText('Chatbot UI',{exact:true}).waitFor();
  await page.screenshot({path:'output/playwright/baseline-chatbot-ui-desktop.png'});
  await page.setViewportSize({width:390,height:844});
  await page.reload();
  await page.getByRole('textbox',{name:'Type a message or type "/" to select a prompt...'}).waitFor();
  await page.screenshot({path:'output/playwright/baseline-chatbot-ui-mobile.png'});
  return {baseline:'Actual March 31 open-source frontend, model-list fixture only',desktop:'1440x900',mobile:'390x844'};
}
