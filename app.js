import {startAuth,signOut,refreshSession} from './auth.js';

'use strict';
const $ = (selector, root=document) => root.querySelector(selector);
const main = $('#content'), sheet = $('#sheet');
const tabs = {home:['House','Home'], coverage:['ShieldCheck','Coverage'], claims:['FileText','Claims'], care:['MapPin','Find care']};
const statuses = ['All claims','Processed','In review'];
const defaultData = () => ({saved:[], submitted:[], read:[]});
let model = defaultData(), owner=null, version='', writing=false;
function clearAccount(){
  owner=null;
  dismiss();
  sheet.replaceChildren();
  $('.toast').hidden=true;
  $('nav').replaceChildren();
  $('.account').replaceChildren();
  model=defaultData(); version=''; draft=null;
  member.name=''; member.id='';
  year=2026;network=0;claimType=0;claimSearch=careSearch='';careType='All';
}
const avatar=size=>`<span class="initials ${size}" aria-hidden="true">${esc(member.name.split(' ').slice(0,2).map(w=>Array.from(w)[0]).join('').toUpperCase())}</span>`;
async function loadAccount(user,initial){
  dismiss();
  if(initial){
    const record=await requestActivity(user);
    owner=user;
    member.name=(user.name||'Cove member').trim().replace(/\s+/g,' ').slice(0,42)||'Cove member';
    const code=user.id.replace(/[^a-zA-Z0-9]/g,'').slice(0,8).toUpperCase();
    member.id='CVH-'+code.slice(0,4)+'-'+code.slice(4);
    model=record.data;version=record.version;
  }
  render();
}
async function requestActivity(user,next,receipt){
  await refreshSession();
  const opts={headers:{'X-Cove-User':user.id},credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(22000)};
  if(next){
    opts.method='PUT';
    opts.headers['If-Match']=version;
    opts.headers['Content-Type']='application/json';
    opts.body=JSON.stringify(next);
  }
  const response=await fetch('/.netlify/functions/activity'+(receipt?'?receipt='+encodeURIComponent(receipt):''),opts);
  if(!response.ok)throw Object.assign(new Error('Account request failed'),{status:response.status});
  if(receipt)return response.blob();
  const data=await response.json();
  const tag=response.headers.get('X-Cove-Version')||response.headers.get('ETag');
  if(!tag||!Array.isArray(data.submitted)||!Array.isArray(data.saved)||!Array.isArray(data.read))throw Error('Missing data');
  return {data,version:tag};
}
async function persist(change){
  if(!owner||writing)return false;
  const user=owner, next=structuredClone(model);
  change(next);
  writing=true;
  document.body.classList.add('saving');
  const before=document.activeElement;
  const surface=sheet.open?sheet:main;
  surface.setAttribute('aria-busy','true');
  try{
    const result=await requestActivity(user,next);
    if(user!==owner)return false;
    model=result.data;
    version=result.version;
    return true;
  }catch(e){
    if(owner!==user)return false;
    if([401,403].includes(e.status)){await signOut('Please log in again.',true);return false}
    if(e.status===412){
      try{
        const actual=await requestActivity(user);
        if(owner!==user)return false;
        model=actual.data;version=actual.version;
        dismiss();render(false);toast('Activity changed elsewhere. Please try again.');
        return false;
      }catch{}
    }
    toast('Couldn’t save. Check your connection and try again.');
    return false;
  }finally{
    writing=false;document.body.classList.remove('saving');
    surface.removeAttribute('aria-busy');
    if(before?.isConnected&&document.activeElement===document.body)before.focus({preventScroll:true});
  }
}
async function saveReceipt(id){
  const user=owner;
  try{
    const file=await requestActivity(user,null,id);
    if(user!==owner)return;
    const link=document.createElement('a');link.download='Cove-demo-'+id+'.txt';
    link.href=URL.createObjectURL(file);document.body.append(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(link.href),30000);
  }catch(e){
    if([401,403].includes(e.status))await signOut('Please log in again.',true);
    else toast('Couldn’t download the sample receipt. Try again.');
  }
}
const money = n => Number(n).toLocaleString('en-US',{style:'currency',currency:'USD',minimumFractionDigits:n%1===0?0:2,maximumFractionDigits:2});
const dateLabel = s => new Date(s+'T12:00:00').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'});
const icon = (key,size=20) => `<svg aria-hidden="true" class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">${paths[key]}</svg>`;
const esc = str => String(str).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const act = (action,text,cls='',ic='')=>`<button class="${cls}" data-do="${action}">${ic?icon(ic):''}${text}</button>`;
const iconBtn = (action,label,ic,cls='')=>`<button aria-label="${esc(label)}" class="icon-btn ${cls}" data-do="${action}">${icon(ic,21)}</button>`;
const jump = (action,text,ic) => act(action,text,'primary',ic);
const chevron = icon('ChevronRight',19);
const entries = pairs => `<dl class="entries">${pairs.map(([key,value]) => `<div><dt>${key}</dt><dd>${value}</dd></div>`).join('')}</dl>`;
const allClaims = () => [...model.submitted,...initialClaims];
const claimStatus = c => c.share===null?'In review':'Processed';
const badge = c => `<span class="badge ${c.share===null?'review':'done'}">${icon(c.share===null?'Clock3':'CircleCheck',15)}${claimStatus(c)}</span>`;
const isSaved = i => model.saved.includes(i);
let page='', year=2026, network=0, careType='All', careSearch='', claimType=0, claimSearch='', draft=null;
let toastTimer, sheetSource;
function toast(message){
  const area=$('.toast');
  if (sheet.open) sheet.append(area); else document.body.append(area);
  area.textContent=message;
  area.hidden=false;
  clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>area.hidden=true,2700);
}
function notices(){
  return [
    ...model.submitted.map(c=>[c.id,`Claim #${c.id} received`,`${providers[c.provider][0]} · In review`,'claim:'+c.id,'FileCheck2']),
    ['processed','Your claim was processed','Bayside Medical Center · Dec 18, 2026','claim:10328','CircleCheck'],
    ['received','A claim is in review','Harbor Pharmacy · Dec 13, 2026','claim:10294','Clock3'],
    ['welcome','Your ID card is ready','View your 2026 member details.','id','IdCard']
  ];
}
function header(){
  $('nav').innerHTML=Object.entries(tabs).map(([k,[i,t]])=>`<a href="#${k}" ${page===k?'aria-current="page"':''}>${icon(i,20)}${t}</a>`).join('');
  const unread=notices().filter(n=>!model.read.includes(n[0])).length;
  $('.account').innerHTML=`${iconBtn('notifications',unread?`Notifications, ${unread} unread`:'Notifications','Bell',unread?'bell unread':'bell')}
    <span class="divider"></span>
    <button class="profile" data-do="profile" aria-label="Member profile">${avatar('small')}<span class="short-name">${esc(member.name.split(' ')[0])}</span>${icon('ChevronDown',16)}</button>`;
}
function heading(text,control=''){
  return `<div class="heading"><h1>${text}</h1>${control}</div>`;
}
function planCard(){
  return `<section class="plan" aria-label="Your health plan">
    <div class="plan-title"><h2>${member.plan}</h2><span class="active"><i></i>Active</span></div>
    <div class="member"><div>Member ID</div><button aria-label="Copy member ID ${member.id}" data-do="copy">${member.id}${icon('Copy',17)}</button></div>
    ${act('id','View ID card','card-button','IdCard')}
  </section>`;
}
function spendingCard(){
  return `<section class="panel spending" aria-label="Plan spending">
    <div class="section-line"><h2>Plan spending</h2>
    <label class="year"><select aria-label="Plan year" id="year">${[2026,2025].map(n=>`<option ${year===n?'selected':''}>${n}</option>`).join('')}</select>${icon('ChevronDown',15)}</label></div>
    ${spending[year].map(([amount,total],i)=>`<div class="metric">
      <div class="metric-line"><button class="metric-name" data-do="metric:${i}" aria-label="${metrics[i][0]} details">${metrics[i][0]}${icon('Info',16)}</button>
      <div class="fraction"><b>${money(amount)}</b> / ${money(total)}</div></div>
      <div role="progressbar" aria-label="${metrics[i][0]}" aria-valuenow="${amount}" aria-valuemin="0" aria-valuemax="${total}" class="track"><span style="width:${amount/total*100}%"></span></div>
      <div class="remaining">${money(total-amount)} remaining</div>
    </div>`).join('')}</section>`;
}
function quickActions(){
  return `<section class="actions"><h2>Quick actions</h2><div class="shortcuts">${[
    ['care','Find care'],['file','Submit claim'],['coverage','View benefits'],['pharmacy','Pharmacy']
  ].map(([cmd,label],i)=>`<button data-do="${cmd}" class="shortcut panel"><span class="object art-${i}"></span>${label}${chevron}</button>`).join('')}</div></section>`;
}
function claimRows(records){
  if(!records.length) return emptyState('No matching claims','Search for a different provider or change the status filter.','allclaims','Clear filters');
  return `<div class="claim-labels"><span>Provider</span><span>Service date</span><span>Status</span><span>Amount billed</span></div>`+records.map(c=>{
    const [name,,type]=providers[c.provider];
    return `<button class="claim-row" data-do="claim:${c.id}">
      <span class="provider-name"><span class="mark color${type}">${icon(benefits[type][0],22)}</span><span class="provider-detail"><strong>${name}</strong><small>${c.service}</small></span></span>
      <span class="date">${dateLabel(c.date)}</span>${badge(c)}<strong class="amount" aria-label="Amount billed ${money(c.amount)}">${money(c.amount)}</strong>${chevron}
    </button>`;
  }).join('');
}
function home(){
  return heading(`Hello, ${esc(member.name.split(' ')[0])}`,`<button class="secondary support" data-do="help">${icon('Headphones',19)}<span>Get help</span></button>`) + `
    <div class="dashboard">
      ${planCard()}${spendingCard()}${quickActions()}
      <section class="panel recent">
        <div class="section-line"><h2>Recent claims</h2>${act('claims','View all','link')}</div>
        ${claimRows(allClaims().slice(0,3))}
      </section>
    </div>`;
}
function coverage(){
  return heading('Coverage',act('id','View ID card','primary','IdCard')) + `
    <div class="coverage-grid">
      <section class="panel plan-info"><div class="section-line"><h2>${member.plan}</h2><span class="badge done">Active</span></div>
      ${entries([['Member',esc(member.name)],['Plan year','Jan 1 – Dec 31, 2026'],['Network','Cove Preferred'],['Group number',member.group]])}</section>
      ${spendingCard()}
    </div>
    <section class="panel block">
      <div class="section-line benefits-line"><h2>Benefits</h2>
        <div class="toggle" role="group" aria-label="Network">${['In network','Out of network'].map((s,i)=>`<button data-do="network:${i}" aria-pressed="${i===network}">${s}</button>`).join('')}</div>
      </div>
      <div class="benefit-rows">${benefitRows()}</div>
    </section>`;
}
function benefitRows(){
  return benefits.map(([ic,title,inside,outside],i)=>`<button class="item" data-do="benefit:${i}"><span class="mark color${i}">${icon(ic,22)}</span>
    <strong>${title}</strong><span class="spacer">${network?outside:inside}</span>${chevron}</button>`).join('');
}
function searchBox(kind,value,label){
  return `<label class="search">${icon('Search',21)}<input type="search" id="${kind}-search" placeholder="${label}" value="${esc(value)}" aria-label="${label}" autocomplete="off" maxlength="80"></label>`;
}
function emptyState(title,copy,command,text,ic='Search'){
  return `<div class="empty">${icon(ic,28)}<h3>${title}</h3><p>${copy}</p>${act(command,text,'secondary')}</div>`;
}
function claimMatches(){
  const needle=claimSearch.trim().toLowerCase();
  return allClaims().filter(c=>(!claimType || statuses[claimType]===claimStatus(c)) && (providers[c.provider][0]+' '+c.service+' #'+c.id).toLowerCase().includes(needle));
}
function claims(){
  return heading('Claims',act('file','Submit claim','primary','Plus')) + `
    <div class="search-bar">${searchBox('claims',claimSearch,'Search by provider or claim ID')}
      <label class="year select-filter">${icon('ListFilter',19)}<select id="claim-type" aria-label="Claim status">${statuses.map((s,i)=>`<option value="${i}" ${claimType===i?'selected':''}>${s}</option>`).join('')}</select>${icon('ChevronDown',16)}</label>
    </div><section aria-label="Claims" class="panel claim-list">${claimRows(claimMatches())}</section>`;
}
const categories = ['All','Primary care','Specialist visits','Urgent care','Lab tests','Pharmacies','Hospital care','Saved'];
function care(){
  return heading('Find care',act('location','Bayview, CA','location','MapPin'))+`
    ${searchBox('care',careSearch,'Search providers or specialties')}
    <div class="filters" role="group" aria-label="Provider filters">${categories.map((s,i)=>`<button aria-pressed="${s===careType}" data-do="filter:${i}">${s==='Saved'?icon('Bookmark',16):''}${s}</button>`).join('')}</div>
    <div id="results">${careMatches()}</div>`;
}
function careMatches(){
  const needle=careSearch.trim().toLowerCase();
  const matches=providers.map((p,i)=>i).filter(i=>{
    const [name,practice,type]=providers[i];
    return (careType==='All'||(careType==='Saved'?isSaved(i):categories[type+1]===careType)) &&
      (name+' '+practice+' '+benefits[type][1]+' '+categories[type+1]).toLowerCase().includes(needle);
  });
  if(!matches.length){
    return `<section class="panel">${careType==='Saved'&&!model.saved.length
      ?emptyState('No saved providers yet','Use the bookmark on a provider to keep it here.','allcare','Browse providers','Bookmark')
      :emptyState('No matching providers','Try another specialty or clear your filters.','allcare','Clear filters')}</section>`;
  }
  return `<div class="result-title" aria-live="polite">${matches.length} in-network provider${matches.length>1?'s':''} near Bayview</div><div class="care-results">${matches.map(i=>{
    const [name,practice,type,distance]=providers[i];
    return `<article class="panel provider"><button class="provider-open" data-do="provider:${i}">
      <span class="mark color${type}">${icon(benefits[type][0],24)}</span><span class="provider-detail"><strong>${name}</strong><small>${practice}</small></span>
      <span class="provider-bottom"><span>${icon('MapPin',16)}${distance} mi</span><span>${benefits[type][2]}</span></span>
      </button>${saveProvider(i)}</article>`;
  }).join('')}</div>`;
}
function saveProvider(i){
  return `<button class="icon-btn save" aria-label="Save ${providers[i][0]}" data-do="save:${i}" aria-pressed="${isSaved(i)}">${icon('Bookmark',21)}</button>`;
}


function present(title,body){
  if(!sheet.open) sheetSource=document.activeElement;
  const status=$('.toast');
  if(status) {document.body.append(status); status.hidden=true}
  sheet.innerHTML=`<div class="sheet-head"><h2 id="sheet-title" tabindex="-1">${title}</h2>${iconBtn('close','Close','X')}</div><div class="sheet-body">${body}</div>`;
  if(!sheet.open) sheet.showModal();
  sheet.scrollTop=0;
  $('#sheet-title').focus({preventScroll:true});
}
function dismiss(){
  if(!sheet.open) return;
  const status=$('.toast');
  if(status) {document.body.append(status); status.hidden=true}
  sheet.close();
  const source = sheetSource?.isConnected ? sheetSource : Array.from(document.querySelectorAll('header [data-do], main [data-do]')).find(b=>b.dataset.do===sheetSource?.dataset.do);
  (source||main).focus({preventScroll:true});
}
function showCard(){
  present('Member ID card',`
    <section class="digital">
      <div class="id-brand"><img width="28" height="28" src="assets/cove.svg" alt="">Cove <span>Demo</span></div>
      <h3>${member.plan}</h3>
      <div class="id-grid">
      ${[['Member',esc(member.name)],['Group', member.group],['Member ID',member.id],['Plan year','2026']].map(([k,v])=>`<div><small>${k}</small><strong>${v}</strong></div>`).join('')}</div>
    </section>
    <p class="fine">Sample card only. This card cannot be used for medical care or billing.</p>
    <div class="button-row">${act('copy','Copy ID','secondary','Copy')}${jump('download','Save card','Download')}</div>`);
}
async function download(){
  const canvas=document.createElement('canvas');
  canvas.width=1200; canvas.height=780;
  const ctx=canvas.getContext('2d');
  const image=new Image();
  image.src='assets/cove.webp';
  await Promise.all([document.fonts.ready,image.decode().catch(()=>{})]);
  ctx.fillStyle='#1847ac';ctx.fillRect(0,0,1200,780);
  if(image.naturalWidth) ctx.drawImage(image,0,-70,1200,522);
  ctx.fillStyle='#f3f7ff'; ctx.fillRect(0,365,1200,415);
  function draw(text,x,y,size,weight,color='#142649',max=1080){
    ctx.font=`${weight} ${size}px "DM Sans", sans-serif`;ctx.fillStyle=color;ctx.fillText(text,x,y,max);
  }
  draw('Cove Health',64,98,42,700,'#fff'); draw(member.plan,64,218,62,700,'#fff');
  draw('Demo member card',64,292,36,500,'#fff');
  [[64,440,'Member',member.name],[744,440,'Group number',member.group],[64,596,'Member ID',member.id],[744,596,'Plan year','2026']].forEach(([x,y,k,v])=>{
    draw(k,x,y,34,500,'#5d6c86');draw(v,x,y+62,46,700,'#142649',x===64?625:410);
  });
  draw('SAMPLE ONLY    •    Not valid for care or billing',64,744,28,700,'#3055a5');
  const a=document.createElement('a');a.download='Cove-sample-card.png';a.href=canvas.toDataURL('image/png');document.body.append(a);a.click();a.remove();
}
function showMetric(i){
  const [amount,total]=spending[year][i];
  present(metrics[i][0],`<p>${metrics[i][1]}</p>
    ${entries([['Plan year',year],['Individual limit',money(total)],['Applied so far',money(amount)],['Remaining',money(total-amount)]])}
    <p class="fine">These totals cover in-network care for ${year}. The amounts reset each January 1.</p>${jump('coverage','View benefits','ShieldCheck')}`);
}
function showBenefit(i){
  const [ic,title,inside,outside,description] = benefits[i];
  present(title,`<p>${description}</p>${entries([['In network',inside],['Out of network',outside]])}
    <p class="fine">These are sample costs for ${member.plan} in 2026.</p>
    ${i===4?jump('pharmacy','View pharmacy benefits','Pill'):jump(`browse:${i===6?0:i}`,'Find a provider','Search')}`);
}
function pharmacy(){
  present('Pharmacy',`<p>Your copay for a 30-day supply at a network pharmacy depends on the drug tier.</p>
    ${entries(pharmacyTiers)}<h3>Nearby pharmacies</h3>${providers.map(([name,,type,miles],i)=>type===4?
      `<button class="item" data-do="provider:${i}"><span class="mark color4">${icon('Pill')}</span><strong>${name}</strong><span class="spacer">${miles} mi</span>${chevron}</button>`:'').join('')}
      <div class="button-row">${jump('browse:4','Find pharmacies','Search')}</div>`);
}
function showProvider(i){
  const [name,practice,type,miles,address]=providers[i];
  present('Provider details',`<div class="summary"><span class="mark color${type}">${icon(benefits[type][0],24)}</span><div><h3>${name}</h3><small>${practice}</small></div>${saveProvider(i)}</div>
    ${entries([['Network','Cove Preferred'],['Service',benefits[type][1]],['Your cost',benefits[type][2]],['Sample location',address+'<br>'+member.city],['Distance from Bayview',miles+' mi']])}
    <div class="button-row">${act('benefit:'+type,'Cost details','secondary')}${jump('file:'+i,'Submit claim','FilePlus2')}</div>`);
}
function showClaim(c){
  if(!c) return dismiss();
  const [name,,type]=providers[c.provider], pending=c.share===null;
  present('Claim #'+c.id,`<div class="summary">
    <span class="mark color${type}">${icon(benefits[type][0],24)}</span><div><h3>${name}</h3><small>${c.service}</small></div></div>
    ${entries([['Status',badge(c)],['Service date',dateLabel(c.date)],['Amount billed',money(c.amount)],...(pending?[['Your share','Pending']]:[['Plan paid',money(c.amount-c.share)],['Your share',money(c.share)]])])}
    <p class="fine">${pending?'This sample claim is in review. The plan payment and your share are still pending.':(c.deductible?money(c.deductible)+' counted toward your deductible. ':'')+money(c.share)+' counted toward your out-of-pocket maximum. This summary is not a bill.'}</p>
    ${c.receipt?`<div class="receipt">${act('receipt:'+c.id,'Download sample receipt','link','Download')}</div>`:''}
    <div class="button-row">${act('provider:'+c.provider,'Provider details','secondary')}${jump('benefit:'+type,'View benefit')}</div>`);
}
function latestDate(){
  const today=new Date();
  const local=new Date(today.getTime()-today.getTimezoneOffset()*60000).toISOString().slice(0,10);
  return local<'2026-01-01' ? '2026-01-01' : local>'2026-12-31' ? '2026-12-31' : local;
}
function fileClaim(){
  const {provider,date,amount,receipt}=draft;
  present('Submit claim',`<p class="demo-note">${icon('Info',18)}<span>This is a demo. Use sample details only. Nothing will be sent to an insurer.</span></p>
    <form id="claim-form">
      <label class="field" for="provider">Provider</label>
      <div class="select-field"><select id="provider" name="provider" required>
        <option value="">Select a provider</option>${providers.map(([name],i)=>`<option value="${i}" ${provider===i?'selected':''}>${name}</option>`).join('')}
      </select>${icon('ChevronDown',18)}</div>
      <label class="field" for="date">Service date</label>
      <input type="date" id="date" name="date" value="${date}" required min="2026-01-01" max="${latestDate()}">
      <label class="field" for="amount">Amount billed (USD)</label>
      <input type="number" name="amount" id="amount" inputmode="decimal" step="0.01" required value="${amount}" min="0.01" max="999999.99" placeholder="0.00">
      <label class="check"><input type="checkbox" name="receipt" ${receipt?'checked':''}>Include a sample receipt</label>
      <button type="submit" class="primary">Review claim</button>
    </form>`);
}
function review(){
  present('Review claim',`${entries([['Member',esc(member.name)],['Provider',providers[draft.provider][0]],['Service date',dateLabel(draft.date)],['Amount billed',money(draft.amount)],['Sample receipt',draft.receipt?'Included':'None']])}
    <p class="fine">This adds a sample claim to your Cove account. You can clear your demo activity from your profile.</p>
    <div class="button-row">${act('edit','Edit','secondary')}${jump('submit','Submit demo claim')}</div>`);
}
async function submit(){
  if(!draft) return;
  const c={...draft,id:String(10329+model.submitted.length),service:benefits[providers[draft.provider][2]][1],share:null};
  if(model.submitted.length>=100){toast('You’ve reached 100 sample claims. Reset the demo to start over.');return}
  if(!await persist(next=>next.submitted.unshift(c)))return;
  draft=null; claimType=0; claimSearch='';
  render(false);
  present('Claim received',`<div class="success">${icon('CircleCheck',52)}<h3>Demo claim #${c.id} is in review</h3>
    <p>${money(c.amount)} at ${providers[c.provider][0]}</p></div>
    <p class="fine">This sample claim is saved to your account. No information was sent to an insurer.</p>
    <div class="button-row">${act('close','Done','secondary')}${jump('claims','View claims','FileText')}</div>`);
}
function profile(){
  present('Your profile',`<div class="summary">${avatar('large')}<div><h3>${esc(member.name)}</h3><small>${esc(owner.email)}</small></div></div>
    ${entries([['Plan',member.plan],['Member ID',member.id],['Location',member.city]])}
    ${[['saved','Bookmark','Saved providers'],['help','Headphones','Get help'],['about','Info','About this beta'],['reset','RotateCcw','Reset demo'],['logout','LogOut','Log out']].map(([cmd,ic,text])=>`<button class="item" data-do="${cmd}">${icon(ic)}<strong>${text}</strong>${chevron}</button>`).join('')}`);
}
function notifications(){
  const unread=notices().filter(([id])=>!model.read.includes(id));
  present('Notifications',`${unread.length?act('mark','Mark all as read','link mark-read','CheckCheck'):''}
    ${notices().map(([id,title,message,cmd,ic])=>`<button class="item notice" data-do="notice:${id}">
    <span class="mark">${icon(ic)}</span><span class="provider-detail"><strong>${title}</strong><small>${message}</small></span>
    ${!model.read.includes(id)?'<i aria-label="Unread"></i>':''}${chevron}</button>`).join('')}`);
}
function help(){
  present('Get help',`<div class="faqs">${faq.map(([title,copy,cmd,label])=>`<details><summary>${title}${icon('ChevronDown',19)}</summary><p>${copy}</p>${act(cmd,label,'link')}</details>`).join('')}</div>`);
}
function about(){
  present('About Cove Health',`<h3>Member app beta</h3><p>This prototype uses a fictional US health plan and provider directory. All prices are in US dollars. The ID card, benefits, and claims are for testing only.</p>
    <p>Cove saves your bookmarks, read notifications, and demo claims to your account across devices. Reset the demo in your profile to clear them. Use sample data only.</p>
    <p class="fine">Icons by Lucide. Set in DM Sans.</p>${jump('close','Done')}`);
}


function render(scroll=true){
  const route=location.hash.slice(1);
  page=Object.hasOwn(tabs,route)?route:'home';
  document.title=tabs[page][1]+' · Cove Health';
  header();
  main.innerHTML=({home,claims,coverage,care})[page]();
  if(scroll) {window.scrollTo(0,0);main.focus({preventScroll:true})}
}
function navigate(to){
  dismiss();
  if(location.hash==='#'+to) render(); else location.hash=to;
}
function filterCare(category){
  careType=category;careSearch='';
  navigate('care');
}
async function command(value,el){
  if(writing||!owner)return;
  const [cmd,key]=value.split(':'), i=Number(key);
  switch(cmd){
    case 'logout':await signOut();break;
    case 'receipt':await saveReceipt(key);break;
    case 'close': dismiss();break;
    case 'id': showCard();break;
    case 'copy':
      if(navigator.clipboard?.writeText) navigator.clipboard.writeText(member.id).then(()=>toast('Member ID copied')).catch(()=>manualCopy());
      else manualCopy();
      break;
    case 'download': download().catch(()=>toast('Unable to save. Take a screenshot of the card.'));break;
    case 'metric': showMetric(i); break;
    case 'network':
      network=i;$('.benefit-rows').innerHTML=benefitRows();
      document.querySelectorAll('.toggle button').forEach((b,j)=>b.setAttribute('aria-pressed',i===j));break;
    case 'benefit': showBenefit(i); break;
    case 'pharmacy': pharmacy();break;
    case 'care': case 'allcare': filterCare('All');break;
    case 'saved': filterCare('Saved');break;
    case 'browse': filterCare(categories[i+1]);break;
    case 'filter':
      careType=categories[i];
      document.querySelectorAll('.filters button').forEach((b,j)=>b.setAttribute('aria-pressed',i===j));
      $('#results').innerHTML=careMatches(); break;
    case 'location': present('Demo location',`<p>The directory shows fictional providers and sample distances from central Bayview, California. Cove does not use your device’s location.</p>${jump('close','Got it')}`);break;
    case 'provider': showProvider(i);break;
    case 'save':
      if(!await persist(next=>{
        if(isSaved(i))next.saved=next.saved.filter(id=>id!==i);else next.saved.push(i);
      }))return;
      if(page==='care') $('#results').innerHTML=careMatches();
      if(sheet.open) el.setAttribute('aria-pressed',isSaved(i));
      else $(`[data-do="save:${i}"]`)?.focus({preventScroll:true});
      toast(isSaved(i)?'Provider saved':'Provider removed from saved');break;
    case 'claim': showClaim(allClaims().find(c=>c.id===key));break;
    case 'allclaims': case 'claims':claimType=0;claimSearch='';navigate('claims');break;
    case 'coverage': network=0;year=2026;navigate('coverage');break;
    case 'file':draft={provider:key===undefined?'':i,date:latestDate(),amount:'',receipt:true};fileClaim();break;
    case 'edit':fileClaim();break;
    case 'submit':submit();break;
    case 'profile':profile();break;
    case 'notifications':notifications();break;
    case 'notice':
      if(!model.read.includes(key)&&!await persist(next=>next.read.push(key)))return;
      header();command(notices().find(n=>n[0]===key)[3]);break;
    case 'mark': if(!await persist(next=>next.read=notices().map(n=>n[0])))return;header();notifications();break;
    case 'help':help(); break;
    case 'about':about();break;
    case 'reset':
      present('Reset demo?',`<p>This removes all demo claims you submitted and saved providers from your account on all devices. Your login will stay active. Sample claims and unread notifications will return to their original state.</p><div class="button-row">${act('profile','Cancel','secondary')}${act('confirm-reset','Reset demo','primary danger')}</div>`);break;
    case 'confirm-reset':
      if(!await persist(next=>Object.assign(next,defaultData())))return;
      year=2026;network=0;claimType=0;claimSearch=careSearch='';careType='All';draft=null;
      dismiss();render(false);toast('Demo reset');break;
  }
}
function manualCopy(){
  present('Copy member ID',`<label class="field" for="copy-id">Select and copy this sample ID</label><input id="copy-id" readonly value="${member.id}">`);
  $('#copy-id').select();
}
document.addEventListener('click',e=>{
  if(writing){e.preventDefault();return}
  if(e.target.closest('.skip')){e.preventDefault();main.focus();main.scrollIntoView();return}
  const action=e.target.closest('[data-do]');
  if(action&&!sheet.open)action.focus({preventScroll:true});
  if(action)command(action.dataset.do,action);
  if(e.target===sheet){
    const rect=sheet.getBoundingClientRect();
    if(e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom)dismiss();
  }
});
sheet.addEventListener('cancel',e=>{e.preventDefault();if(!writing)dismiss()});
document.addEventListener('change',e=>{
  if(e.target.id==='year'){
    year=Number(e.target.value);
    $('.spending').outerHTML=spendingCard();
    $('#year').focus({preventScroll:true});
  }
  if(e.target.id==='claim-type'){
    claimType=Number(e.target.value);$('.claim-list').innerHTML=claimRows(claimMatches());
  }
});
document.addEventListener('input',e=>{
  if(e.target.id==='care-search'){careSearch=e.target.value;$('#results').innerHTML=careMatches()}
  if(e.target.id==='claims-search'){claimSearch=e.target.value;$('.claim-list').innerHTML=claimRows(claimMatches())}
});
document.addEventListener('submit',e=>{
  if(e.target.id!=='claim-form')return;
  e.preventDefault();
  const fields=new FormData(e.target);
  draft={provider:Number(fields.get('provider')),date:fields.get('date'),amount:Number(fields.get('amount')),receipt:fields.has('receipt')};
  review();
});
startAuth({render:loadAccount,clear:clearAccount,root:main,icon});

