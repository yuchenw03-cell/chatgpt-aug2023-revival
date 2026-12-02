async (page) => {
  await page.setViewportSize({width:1440,height:900});
  await page.reload();
  await page.getByRole('navigation').getByRole('button',{name:'Docker 实测：CSV、图表与多轮变量',exact:true}).click();
  return {loaded:true};
}
