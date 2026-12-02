async (page) => {
  const checks=[];
  const check=(value,name)=>{if(!value)throw new Error(name);checks.push(name);};
  await page.setViewportSize({width:1440,height:1000});
  await page.getByRole('button',{name:'Backend',exact:true}).click();
  check(await page.getByText('Code Interpreter · 2023-07-12 capture',{exact:true}).isVisible(),'code mode identifies the historical prompt');
  await page.screenshot({path:'output/playwright/prompt-profile-code.png'});
  await page.getByRole('button',{name:'Close dialog',exact:true}).click();
  await page.getByRole('textbox',{name:'Send a message',exact:true}).fill('TEST_FIXTURE_ONLY: historical inline and display math');
  await page.getByRole('button',{name:'Send message',exact:true}).click();
  await page.getByRole('button',{name:'Regenerate response',exact:true}).waitFor();
  await page.locator('.katex-display').waitFor();
  check(await page.locator('.katex').count()===2,'historical inline and display math render');
  check((await page.locator('.markdown').innerText()).includes('Price: $20.'),'currency is not absorbed by math');
  check((await page.locator('.code-block code').innerText()).includes('\\(code\\)'),'code retains literal historical delimiters');
  await page.screenshot({path:'output/playwright/prompt-math-fixture.png'});
  await page.getByRole('button',{name:'New chat',exact:true}).first().click();
  await page.getByRole('button',{name:'GPT-3.5',exact:true}).click();
  await page.getByRole('button',{name:'Settings',exact:true}).click();
  await page.getByRole('button',{name:'Backend',exact:true}).click();
  check(await page.getByText('Revival application prompt',{exact:true}).isVisible(),'normal chat retains its own application prompt');
  return {scope:'Prompt configuration and synthetic-response rendering only; no real model or Python execution',checks};
}
