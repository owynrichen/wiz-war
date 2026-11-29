import {chromium} from 'playwright';
const b=await chromium.launch();const d=process.cwd();
for(const k of ['gilded-stage','bright-codex','storybook-gilt']){
 for(const [f,w,h,o] of [['menu',1440,900,'menu'],['game',1440,900,'game'],['game',390,844,'phone']]){const p=await b.newPage({viewport:{width:w,height:h},deviceScaleFactor:w<500?2:1});await p.goto(`file://${d}/${k}/${f}.html`);await p.waitForLoadState('networkidle');await p.screenshot({path:`${k}-${o}.png`});await p.close();}}
const p=await b.newPage({viewport:{width:2400,height:1400}});await p.goto(`file://${d}/contact.html`);await p.waitForTimeout(500);await p.screenshot({path:'contact-sheet.png',fullPage:true});await b.close();
