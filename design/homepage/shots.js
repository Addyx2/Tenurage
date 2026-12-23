// Takes the homepage's Assets pictures from the demo data.
// Seed first (npm run db:seed), then start a local build with any value in
// ANTHROPIC_API_KEY and SERPAPI_KEY (nothing is called), so the page looks as it does with them on:
//   node shots.js http://localhost:3000 <output folder>
const {chromium}=require('playwright');
const [,,U,out]=process.argv;
(async()=>{const b=await chromium.launch();
for(const [kind,viewport,height] of [['desktop',{width:1440,height:1400},770],['phone',{width:390,height:1100},640]]){
  const p=await b.newPage({viewport,deviceScaleFactor:2,locale:'en-GB'});
  await p.goto(U+'/login');await p.fill('input[name=email]','admin@tenurage.demo');await p.fill('input[name=password]','tenurage123');await p.click('button[type=submit]');await p.waitForURL('**/today');
  await p.goto(U+'/assets',{waitUntil:'networkidle'});
  await p.goto(U+await p.locator('main a[href$="/assets"]:has-text("3 Ashley Hill")').first().getAttribute('href'),{waitUntil:'networkidle'});await p.evaluate(()=>document.fonts.ready);
  await p.addStyleTag({content:'[class*="fixed"],main a:has(svg.lucide-arrow-left){visibility:hidden!important}'});
  const r=await p.locator('main h1').first().boundingBox();const pad=kind==='phone'?r.x:32;
  await p.screenshot({path:`${out}/assets-${kind}.png`,clip:{x:r.x-pad,y:r.y-pad,width:kind==='phone'?390:1184,height}});
  await p.close()}
await b.close()})().catch(e=>{console.error(e);process.exit(1)});
