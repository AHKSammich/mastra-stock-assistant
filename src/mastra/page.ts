import { catalog, lookup } from "./stock";
const recording = `<h2>Stock assistant</h2>
<p>Recorded example, live chat is off in this public demo</p>
<div id="chat" style="height:auto">
<div class="me">Can we ship 120 blue widgets?</div>
<div>Yes. Pick 80 from North and 40 from South.</div>
<div class="me">What if we need another 30?</div>
<div>We would be five short.</div>
</div>`;

const livePanel = `<div class="row"><h2>Ask the assistant</h2><button id="reset">New chat</button></div>
<button class="prompt">Can we ship 120 blue widgets?</button> <button class="prompt">What if we need another 30?</button>
<label style="display:block;margin-top:8px">Access code (if required)<input id="code" type="password" autocomplete="off" style="padding:7px"></label>
<div id="chat" aria-live="polite"></div><form id="question"><input name="text" aria-label="Stock question" placeholder="Ask about stock or deliveries" maxlength="320" required><button type="submit">Send ↗</button></form>`;

const chatScript = `let thread
function bubble(text,me=false){const div=document.createElement('div');div.textContent=text;if(me)div.className='me';$('chat').append(div);$('chat').scrollTop=$('chat').scrollHeight}
$('reset').onclick=()=>{thread=undefined;$('chat').replaceChildren();bubble('Ask me about blue widgets, green totes or red label rolls. I can check stock and suggest a pick.')}
$('reset').click()
document.querySelectorAll('.prompt').forEach(b=>b.onclick=()=>{$('question').elements.text.value=b.textContent;$('question').requestSubmit()})
$('question').onsubmit=async e=>{
 e.preventDefault()
 const box=e.target.elements.text,text=box.value.trim()
 if(!text||box.disabled)return
 bubble(text,true);box.value=''
 const controls=document.querySelectorAll('section:last-child button,#question input')
 controls.forEach(c=>c.disabled=true)
 try{const data=await post('/ask',{text,thread},$('code').value?{'X-Demo-Access-Code':$('code').value}:{});thread=data.thread;bubble(data.answer)}
 catch(err){box.value=text;bubble(err.message)}
 finally{controls.forEach(c=>c.disabled=false);box.focus()}
}
`;

export const page = (live: boolean) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Stock Desk | Pick planning</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f4f5ef;color:#172c28;font:16px/1.5 system-ui}header{background:#13362f;color:white;padding:19px 6%;display:flex;justify-content:space-between;align-items:center}header b{font-size:21px}header span,small,label{font: bold 12px monospace;letter-spacing:1px;text-transform:uppercase}header span{color:#d4ec9b}main{width:min(1120px,90%);margin:40px auto}h1{font-size:clamp(32px,5vw,52px);letter-spacing:-2px;margin:0}p{margin:4px 0 18px;color:#45615a}.grid{display:grid;grid-template-columns:1.2fr 1fr;gap:22px;margin-top:28px}section{background:white;border:1px solid #d7dfd8;border-radius:16px;padding:clamp(16px,3vw,30px);min-width:0}h2{font-size:21px;margin:0 0 20px}form,.row{display:flex;gap:10px;align-items:end;flex-wrap:wrap}label:first-child,input[name=text]{flex:1}input,select,button{font:inherit;font-size:15px;border:1px solid #bccac4;padding:12px;border-radius:8px;background:white;color:inherit;max-width:100%}input,select{display:block;margin-top:5px;width:100%;min-width:0}input[type=number]{width:92px}button{cursor:pointer;font-weight:600}button:hover{border-color:#17694e}button:disabled{opacity:.6}button[type=submit]{background:#164e43;color:white}table{width:100%;text-align:right;border-collapse:collapse;font-size:14px;margin:22px 0}td,th{padding:11px 3px;border-bottom:1px solid #dee6df}th:first-child,td:first-child{text-align:left}article{background:#e3f2d7;border-radius:12px;padding:18px;margin:16px 0}article.warn{background:#ffebcc}strong{font-size:24px;display:block}#chat{height:300px;overflow:auto;display:flex;flex-direction:column;gap:10px;margin:15px 0}#chat div{background:#f0f3ee;border-radius:12px;padding:12px;max-width:94%;white-space:pre-wrap;overflow-wrap:anywhere}#chat .me{align-self:end;background:#154b40;color:white}.row{justify-content:space-between;align-items:baseline}.row button,.prompt{font-size:13px;padding:7px 10px;margin-bottom:6px}small{font-size:11px;color:#38634e}footer{margin-top:25px;color:#526862;font-size:13px}@media(max-width:820px){.grid{grid-template-columns:1fr}main{margin:20px auto}header span{font-size:10px}#chat{height:210px}}
</style>
<header><b>▤ &nbsp;Stock Desk</b><span>● &nbsp;Simulation</span></header>
<main><h1>Can we ship today?</h1><p>Plan a pick across two warehouses. Reserved units and inbound deliveries stay out of today's supply.</p>
<div class="grid"><section><h2>Pick planner</h2>
<form id="planner"><label>Product<select name="sku">${catalog.map((p) => '<option value="' + p.sku + '">' + p.name + " · " + p.sku + "</option>").join("")}</select></label><label>Units<input name="quantity" type="number" min="1" max="9999" required value="120"></label><button type="submit">Plan pick</button></form>
<div id="result" aria-live="polite"></div></section>
<section>${live ? livePanel : recording}</section></div>
<footer>Fictional inventory · Read-only plans · Powered by Mastra${live ? " &nbsp; / &nbsp; Demo conversations are traced. Use sample data only." : ""}</footer></main>
<script>
const products=${JSON.stringify(catalog.map((p) => lookup(p.sku)))}
const $=id=>document.getElementById(id)
async function post(path,data,headers={}){
 const response=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(data)})
 const body=await response.json()
 if(!response.ok)throw Error(body.error||'Request failed')
 return body
}
let version=0
async function plan(){
 const id=++version,form=$('planner'),sku=form.elements.sku.value,quantity=Number(form.elements.quantity.value)
 $('result').textContent='Checking stock…'
 try{
 const {plan:p,scores}=await post('/pick',{sku,quantity})
 if(id!==version)return
 const item=products.find(x=>x.sku===sku)
 $('result').innerHTML='<table><thead><tr><th>Site</th><th>On hand</th><th>Reserved</th><th>Free</th><th>Pick</th></tr></thead><tbody>'+item.sites.map(s=>'<tr><td>'+s.site+'</td><td>'+s.onHand+'</td><td>'+s.reserved+'</td><td>'+s.available+'</td><td><b>'+(p.picks.find(x=>x.site===s.site)?.units||0)+'</b></td></tr>').join('')+'</tbody></table><article class="'+(p.shortage?'warn':'')+'"><small>'+p.sku+' · '+p.available+' available</small><strong>'+(p.quantity-p.shortage)+' of '+p.quantity+' ready</strong>'+(p.shortage?p.shortage+' units short':'Order covered')+'</article><p>'+(item.incoming?item.incoming+' more due '+item.eta+'.':'No inbound delivery scheduled.')+'</p><small>'+scores.map(s=>s.id+' '+(s.score?'✓':'failed')).join(' &nbsp; ')+'</small>'
 }catch(e){if(id===version)$('result').textContent=e.message}
}
$('planner').onsubmit=e=>{e.preventDefault();plan()}
$('planner').oninput=()=>{version++;$('result').textContent='Select Plan pick to refresh.'}
plan()
${live ? chatScript : ""}
</script></html>`;
