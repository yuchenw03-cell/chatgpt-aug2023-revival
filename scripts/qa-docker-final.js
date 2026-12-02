async (page) => {
  await page.setViewportSize({width:1440,height:900});
  const scroll=page.getByRole('button',{name:'Scroll to bottom',exact:true});
  if(await scroll.count()) await scroll.click();
  await page.getByRole('textbox',{name:'Send a message',exact:true}).scrollIntoViewIfNeeded();
  await page.screenshot({path:'output/playwright/docker-upload-success.png'});
  const first=page.getByRole('article').nth(1);
  while(await first.getByRole('button',{name:'Show work',exact:true}).count()) await first.getByRole('button',{name:'Show work',exact:true}).first().click();
  const work=first.locator('.work-panel').last();
  await work.scrollIntoViewIfNeeded();
  await page.screenshot({path:'output/playwright/docker-real-work.png'});
  return {screenshots:'Actual local Docker output and successful browser upload'};
}
