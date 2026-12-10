import { statuses } from '/statuses.mjs';

const $ = selector => document.querySelector(selector);
const main = $('#main');
const dialog = $('#editor');
const form = $('#edit-form');
const sync = $('#sync');
const variants = {
  local:{name:'MapAble Local', label:'Local', icon:'pin', type:'Service discovery'},
  neighbourhood:{name:'MapAble Neighbourhood', label:'Neighbourhood', icon:'people', type:'Direct engagement'}
};
const groups = [
  ['Workspace',[['overview','Overview','grid'],['compare','Compare variants','compare']]],
  ['Design',[['local','MapAble Local','pin'],['neighbourhood','MapAble Neighbourhood','people'],['workflows','Workflow maps','flow'],['integration','Core integration','core']]],
  ['Delivery',[['decisions','Decision log','decision'],['pilot','Pilot & actions','flag'],['sources','Evidence register','file']]]
];
const icons = {
  grid:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  compare:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M12 5v14"/>',
  pin:'<path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
  people:'<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a5 5 0 0 1 5-5h2a5 5 0 0 1 5 5v2M16 5a3 3 0 0 1 0 6m1 3a5 5 0 0 1 4 5v1"/>',
  flow:'<rect x="3" y="3" width="7" height="5" rx="1"/><rect x="14" y="16" width="7" height="5" rx="1"/><path d="M7 8v10h7m4-2V7h-4"/>',
  core:'<rect x="8" y="8" width="8" height="8" rx="2"/><path d="M12 8V3m0 13v5m4-9h5m-13 0H3"/>',
  decision:'<path d="M6 3h9l4 4v14H6zM10 10h5m-5 4h5m-5 4h3"/>',
  flag:'<path d="M5 21V4m0 1c5-4 9 4 14 0v10c-5 4-9-4-14 0"/>',
  file:'<path d="M5 3h10l4 4v14H5zM14 3v5h5M9 12h6m-6 4h6"/>'
};
const icon = name => '<span class="icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+icons[name]+'</svg></span>';
const esc = value => String(value??'').replace(/[&<>"']/g, ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const safeUrl = value => /^https:\/\//i.test(value??'') ? esc(value) : '';
const pill = text => '<span class="pill '+esc(text.toLowerCase().replaceAll(' ','-'))+'">'+esc(text)+'</span>';
const link = (href,label,style='outline') => `<a class="button ${style}" href="#${href}">${label}</a>`;
const edit = (section,id,label='Edit') => `<button class="button edit" type="button" data-edit="${esc(section)}" data-id="${esc(id)}" aria-label="${esc(label)}">${id?'Edit':esc(label)}</button>`;
const head = (section,title,description) => `<header class="page-heading"><p class="eyebrow">${section}</p><h1>${title}</h1><p>${description}</p></header>`;
let documentState;
let sources = [];
let revision = 0;
let loaded = false;
let activeEditor;
let navigation = 'overview';
let mapObserver;
const decisionFilter = {query:'',scope:'All variants',status:'All statuses'};

function sectionRows(doc, type) {
  return type.startsWith('flow-') ? doc.workflows[type.slice(5)] : doc[type];
}

function renderNav() {
  $('#nav').innerHTML = groups.map(([title,entries]) => `<div class="nav-group"><span class="nav-label">${title}</span>${entries.map(([hash,label,symbol])=>`<a href="#${hash}" class="nav-link"${hash===navigation?' aria-current="page"':''}>${icon(symbol)}${label}</a>`).join('')}</div>`).join('');
  $('#breadcrumb').textContent = groups.flatMap(group=>group[1]).find(entry=>entry[0]===navigation)[1];
}

function variantCard(key) {
  const variant = variants[key];
  const purpose = documentState.comparison.find(row=>row.id==='purpose')?.[key];
  return `<article class="card variant-card ${key}">
    <div class="variant-title"><span class="variant-icon">${icon(variant.icon)}</span><div><p class="eyebrow">${variant.type}</p><h3>${variant.name}</h3></div></div>
    <p class="sub">${esc(purpose)}</p>${link(key,'Open design brief')}
  </article>`;
}

function overview() {
  const open = documentState.decisions.filter(row=>!['Decided','Deferred'].includes(row.status)).length;
  const active = documentState.actions.filter(row=>row.status!=='Done').length;
  const gates = documentState.integration.filter(row=>row.status==='Design gate').length;
  const stats = [[open,'Active decisions','decisions','decision'],[active,'Pending actions','pilot','flag'],[gates,'Design gates','integration','core']];
  return `<section class="hero" aria-labelledby="hero-heading"><canvas id="map-pattern" aria-hidden="true"></canvas><div class="hero-copy"><p class="eyebrow">Australian Disability Ltd</p><h1 id="hero-heading">MapAble Variant Studio</h1><p>Design and track two local support experiences, from early co-design through to MapAble Core integration.</p>${link('compare','Compare variants','light')}</div></section>
    <section class="section" aria-labelledby="variants-heading"><div class="section-head"><h2 id="variants-heading">The variants</h2>${link('workflows','View workflow maps')}</div><div class="two">${Object.keys(variants).map(variantCard).join('')}</div></section>
    <section class="section" aria-labelledby="tracking-heading"><div class="section-head"><h2 id="tracking-heading">Delivery tracker</h2></div><div class="stats">${stats.map(([count,label,hash,symbol])=>`<a class="card" href="#${hash}">${icon(symbol)}<div><strong>${count}</strong><span>${label}</span></div></a>`).join('')}</div></section>
    <section class="section card"><h2>Pilot boundary</h2><p class="sub">Start with non-exclusive partner discovery and synthetic rehearsals. Local partners can publish supply and respond to enquiries. In Neighbourhood, participants and workers decide whether to engage directly. A partner can provide an optional continuity pathway.</p></section>`;
}

function paintMap() {
  const canvas = $('#map-pattern');
  if (!canvas) return;
  const paint = () => {
    const width = canvas.clientWidth, height = canvas.clientHeight;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = width*ratio;
    canvas.height = height*ratio;
    const ctx = canvas.getContext('2d');
    ctx.scale(ratio,ratio);
    const centreX = width*.83, centreY = height*.49, scale = Math.min(width/880,1.14);
    ctx.translate(centreX,centreY);
    ctx.scale(scale,scale);
    const fade = ctx.createLinearGradient(-430,0,290,0);
    fade.addColorStop(0,'rgba(164,181,255,0)');
    fade.addColorStop(.59,'rgba(164,181,255,.31)');
    fade.addColorStop(1,'rgba(191,167,246,.18)');
    ctx.strokeStyle = fade;
    ctx.lineWidth = 1;
    for(let contour=0; contour<14; contour++) {
      ctx.beginPath();
      for(let i=0;i<=125;i++){
        const angle = i/125*Math.PI*2;
        const base = 23 + contour*15;
        const radius = base + Math.sin(3*angle+contour*.23)*8 + Math.cos(5*angle)*4;
        const x = Math.cos(angle)*radius*1.55;
        const y = Math.sin(angle)*radius*.87 + Math.cos(angle)*radius*.2;
        if(i===0) ctx.moveTo(x,y);
        else ctx.lineTo(x,y);
      }
      ctx.stroke();
    }
    ctx.strokeStyle='#b8b4ff99';
    ctx.lineWidth=1.6;
    ctx.setLineDash([4,6]);
    ctx.beginPath();
    ctx.moveTo(-128,67);
    ctx.bezierCurveTo(-69,-33,21,38,101,-65);
    ctx.stroke();
    ctx.setLineDash([]);
    for(const [x,y,color] of [[-128,67,'#adbaff'],[101,-65,'#f2bfea']]){
      ctx.beginPath();ctx.arc(x,y,16,0,Math.PI*2);ctx.globalAlpha=.27;ctx.fillStyle=color;ctx.fill();
      ctx.beginPath();ctx.arc(x,y,5.5,0,Math.PI*2);ctx.globalAlpha=1;ctx.fill();
    }
  };
  paint();
  mapObserver = new ResizeObserver(paint);
  mapObserver.observe(canvas);
}

function compare() {
  return head('Workspace','Compare variants','Review the design side by side. Edits are reflected in both design briefs.')+
    `<div class="table-wrap"><table class="compare-table" role="table"><caption>Design comparison</caption><thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">Topic</th><th scope="col" role="columnheader">MapAble Local</th><th scope="col" role="columnheader">MapAble Neighbourhood</th><th scope="col" role="columnheader">Edit</th></tr></thead><tbody role="rowgroup">${documentState.comparison.map(row=>`<tr role="row"><th scope="row" role="rowheader">${esc(row.title)}</th><td role="cell" data-label="Local"><p>${esc(row.local)}</p></td><td role="cell" data-label="Neighbourhood"><p>${esc(row.neighbourhood)}</p></td><td role="cell">${edit('comparison',row.id,'Edit '+row.title)}</td></tr>`).join('')}</tbody></table></div>`;
}
function brief(key) {
  const variant = variants[key];
  const purpose = documentState.comparison.find(row=>row.id==='purpose');
  const scope = variant.label;
  const relevant = rows => rows.filter(row=>row.scope===scope||row.scope==='Both');
  return head(variant.type,variant.name,esc(purpose?.[key]))+
    `<div class="pills">${link('workflows','Workflow maps')}${link('integration','Core integration')}${link('compare','Compare variants')}</div>
    <section class="section two" aria-label="Design topics">${documentState.comparison.map(row=>`<article class="fact"><div class="rowtop"><h2>${esc(row.title)}</h2>${edit('comparison',row.id,'Edit '+row.title)}</div><p class="notes sub">${esc(row[key])}</p></article>`).join('')}</section>
    <section class="section"><h2>Decisions</h2>${entries('decisions',relevant(documentState.decisions))}</section>
    <section class="section"><h2>Pilot actions</h2>${entries('actions',relevant(documentState.actions))}</section>`;
}
function workflows(){
  return head('Design','Workflow maps','Follow each participant journey in order. Each step includes a recovery or consent branch.')+
    `<div class="two">${Object.entries(variants).map(([key,variant])=>`<section class="flow ${key}"><div class="section-head flow-head"><h2>${variant.name}</h2>${edit('flow-'+key,'','Add step')}</div><ol class="flow-list">${documentState.workflows[key].map(row=>`<li><div><div class="rowtop"><h3>${esc(row.title)}</h3>${edit('flow-'+key,row.id,'Edit '+row.title)}</div><p class="notes sub">${esc(row.detail)}</p><p class="branch">${esc(row.exception)}</p></div></li>`).join('')}</ol></section>`).join('')}</div>`;
}
function entries(type,rows) {
  if(!rows.length) return '<p class="empty">No records match these filters.</p>';
  return '<div class="log-list">'+rows.map(row=>`<article class="card">
    <div class="rowtop"><h3>${esc(row.title)}</h3>${edit(type,row.id,'Edit '+row.title)}</div>
    <div class="pills">${pill(row.scope)}${pill(row.status)}</div>
    <p class="notes">${esc(row.detail)}</p><p class="meta"><strong>Owner</strong> · ${esc(row.owner)}</p>
    <p class="notes sub"><strong>${type==='decisions'?'Evidence / rationale':'Evidence to verify'}</strong> · ${esc(row.evidence)}</p>
    ${row.updated?'<p class="meta">Updated '+esc(new Date(row.updated).toLocaleString('en-AU',{timeZone:'Australia/Sydney',dateStyle:'medium',timeStyle:'short'}))+' Sydney time</p>':''}
  </article>`).join('')+'</div>';
}
const options = (values,selected) => values.map(value=>`<option${value===selected?' selected':''}>${esc(value)}</option>`).join('');
function decisions(){
  return head('Delivery','Decision log','Record proposals, evidence, accountable owners and decisions for either variant or both.')+
    `<div class="section-head"><div class="filters"><label>Search decisions<input id="decision-search" value="${esc(decisionFilter.query)}" type="search" placeholder="Title, owner or evidence"></label><label>Variant<select id="decision-scope">${options(['All variants','Local','Neighbourhood','Both'],decisionFilter.scope)}</select></label><label>Status<select id="decision-status">${options(['All statuses',...statuses.decisions],decisionFilter.status)}</select></label></div>${edit('decisions','','Add decision')}</div><p id="decision-count" class="meta" role="status"></p><div id="decisions-list"></div>`;
}
function renderDecisionList() {
  const target = $('#decisions-list');
  if(!target) return;
  const {query,scope,status} = decisionFilter;
  const matching = documentState.decisions.filter(row=>
    (scope==='All variants'||row.scope===scope) && (status==='All statuses'||row.status===status)
    && [row.title,row.detail,row.owner,row.evidence].join(' ').toLowerCase().includes(query.trim().toLowerCase())
  );
  $('#decision-count').textContent = matching.length+' of '+documentState.decisions.length+' decisions';
  target.innerHTML = entries('decisions',matching);
}
function pilot(){
  return head('Delivery','Pilot & actions','Track discovery, supervised rehearsals and a conditional real-service pilot. Each variant has its own readiness decision.')+
    `<div class="two">${Object.entries(variants).map(([key,variant])=>`<article class="card variant-card ${key}"><h2>${variant.label} pilot assumptions</h2><p class="sub notes">${esc(documentState.comparison.find(row=>row.id==='pilot')?.[key])}</p>${edit('comparison','pilot','Edit pilot assumptions')}</article>`).join('')}</div>
    <section class="section"><div class="section-head"><h2>Next actions</h2>${edit('actions','','Add action')}</div>${entries('actions',documentState.actions)}</section>
    <section class="section"><div class="section-head"><h2>Risk register</h2>${edit('risks','','Add risk')}</div>${entries('risks',documentState.risks)}</section>`;
}
function integration(){
  return head('Design','Core integration','Map the proposed connection points, name each domain owner and update the evidence as implementation progresses.')+
    `<section class="topology" aria-label="Both variants connect to shared MapAble Core services"><div class="two"><article class="card variant-card local"><h3>Local</h3><p class="sub">Discovery and enquiry</p></article><article class="card variant-card neighbourhood"><h3>Neighbourhood</h3><p class="sub">Direct negotiation</p></article></div><div class="connector" aria-hidden="true"></div><div class="stem" aria-hidden="true"></div><div class="core-node"><h3>MapAble Core</h3><p>Identity · authority · consent · audit</p></div></section>
    <div class="callout"><p>Use shared contracts in canonical MapAble. Reconcile selected MapAble-new capabilities with their migrations, web and mobile boundaries, and tests. Track discovery, enquiry, negotiation, allocation and payment readiness independently.</p></div>
    <section class="section"><div class="section-head"><h2>Subsystem connections</h2>${edit('integration','','Add dependency')}</div><div class="log-list">${documentState.integration.map(row=>`<article class="card"><div class="rowtop"><h3>${esc(row.title)}</h3>${edit('integration',row.id,'Edit '+row.title)}</div><div class="pills">${pill(row.status)}</div><p class="meta"><strong>Owner</strong> · ${esc(row.owner)}</p><div class="two"><p class="notes"><strong>Local</strong><br>${esc(row.local)}</p><p class="notes"><strong>Neighbourhood</strong><br>${esc(row.neighbourhood)}</p></div><p class="notes sub"><strong>Evidence / gate</strong> · ${esc(row.evidence)}</p></article>`).join('')}</div></section>
    <section class="section"><div class="section-head"><h2>Repository and deployment references</h2>${edit('baseline','','Add reference')}</div><div class="log-list">${documentState.baseline.map(row=>`<article class="card baseline"><div class="rowtop"><h3>${esc(row.title)}</h3>${edit('baseline',row.id,'Edit '+row.title)}</div><p class="meta"><time datetime="${esc(row.date)}">${esc(row.date)}</time> · ${safeUrl(row.url)?`<a href="${safeUrl(row.url)}">${esc(row.reference)}</a>`:esc(row.reference)}</p><p class="notes sub">${esc(row.detail)}</p></article>`).join('')}</div></section>`;
}
function evidence(){
  return head('Delivery','Evidence register','Source material for the design records.')+
    (!sources.length?'<p>Evidence links are available in the original private Studio.</p>':'')+
    `<div class="source-list two">${sources.map(([title,kind,description,url])=>`<article class="card"><p class="eyebrow">${esc(kind)}</p><h2>${esc(title)}</h2><p class="sub">${esc(description)}</p>${safeUrl(url)?`<a href="${safeUrl(url)}">Open ${esc(title)}</a>`:""}</article>`).join('')}</div>`;
}
const pages = {overview,compare,local:()=>brief('local'),neighbourhood:()=>brief('neighbourhood'),workflows,decisions,pilot,integration,sources:evidence};

function render() {
  mapObserver?.disconnect();
  main.innerHTML = pages[navigation]();
  renderDecisionList();
  paintMap();
}
function route(focus=false){
  const hash = location.hash.slice(1) || document.body.dataset.variant;
  if(hash==='main' && focus) return;
  const view = hash==='main' ? document.body.dataset.variant : hash;
  navigation = Object.hasOwn(pages,view)?view:'overview';
  renderNav();
  if(loaded) render();
  if(focus){ main.focus({preventScroll:true}); window.scrollTo(0,0); }
}

const titleField = ['title','Title'];
const ownerField = ['owner','Accountable owner'];
const areaField = ['scope','Variant',['Local','Neighbourhood','Both']];
const large = (key,label) => [key,label,'long'];
const schemas = {
  comparison:[titleField,large('local','MapAble Local'),large('neighbourhood','MapAble Neighbourhood')],
  flow:[titleField,large('detail','Step'),large('exception','Recovery or consent branch')],
  integration:[titleField,ownerField,large('local','MapAble Local'),large('neighbourhood','MapAble Neighbourhood'),['status','Status',statuses.integration],large('evidence','Evidence or acceptance gate')],
  baseline:[titleField,['reference','Commit SHA or reference'],['date','Checked date','date'],['url','Evidence URL (HTTPS)','url'],large('detail','Observation and next check')]
};
for(const type of ['decisions','actions','risks']) schemas[type]=[titleField,areaField,['status','Status',statuses[type]],ownerField,large('detail',type==='decisions'?'Decision / proposal':'Details'),large('evidence',type==='decisions'?'Evidence / rationale':'Evidence to verify')];

function setSync(message, issue=false){
  sync.textContent = message;
  sync.classList.toggle('issue',issue);
}
function openEditor(button) {
  const {edit:type,id} = button.dataset;
  if(!loaded){setSync('Edits unavailable. Reload to retry.',true);return;}
  const schema = schemas[type.startsWith('flow-')?'flow':type];
  const current = sectionRows(documentState,type).find(row=>row.id===id)??{};
  activeEditor = {type,id,schema,openedRevision:revision,trigger:button};
  $('#edit-heading').textContent = id ? 'Edit '+current.title : button.textContent.trim();
  $('#form-message').textContent = '';
  $('#fields').innerHTML = schema.map(([key,label,kind])=>{
    const value = current[key]??(key==='scope'?'Both':'');
    const attrs = `name="${key}" id="field-${key}" required`;
    const input = Array.isArray(kind)?`<select ${attrs}>${options(kind,value)}</select>`:
      kind==='long'?`<textarea ${attrs} maxlength="3000">${esc(value)}</textarea>`:
      `<input ${attrs} type="${kind??'text'}" maxlength="250" value="${esc(value)}">`;
    return `<label for="field-${key}">${label}${input}</label>`;
  }).join('')+'<p class="meta">Use planning or synthetic information. Leave participant and worker records in their authorised systems.</p>';
  dialog.showModal();
  $('#field-title').focus();
}

async function loadStore(){
  try{
    const response=await fetch('/api/workspace',{cache:'no-store'});
    if(!response.ok) throw new Error('Read failed');
    const data=await response.json();
    documentState=data.document;
    sources=data.sources;
    $('#export').disabled=false;
    revision=data.revision;
    loaded=true;
    setSync(revision?'Private workspace · revision '+revision:'Private workspace');
    const active = document.activeElement;
    render();
    if(active?.isConnected===false && active?.dataset.edit) matchingTrigger(active)?.focus();
  }catch{
    setSync('Workspace unavailable',true);
    if(!loaded) main.innerHTML='<h1>Workspace unavailable</h1><p>Reload the page to try again.</p>';
  }
}
function matchingTrigger(old) {
  return [...main.querySelectorAll('[data-edit]')].find(button=>button.dataset.edit===old.dataset.edit&&button.dataset.id===old.dataset.id);
}
async function save(event) {
  event.preventDefault();
  if(!activeEditor || $('#save-edit').disabled) return;
  const editor=activeEditor;
  const fields=Object.fromEntries([...new FormData(form)].map(([key,value])=>[key,value.trim()]));
  const message=$('#form-message');
  if(Object.values(fields).some(value=>!value) || ('url' in fields && !safeUrl(fields.url))){
    message.textContent='Complete all fields and use an HTTPS evidence link where required.';
    return;
  }
  if(editor.openedRevision!==revision){
    message.textContent='A newer revision is available. Copy any draft text you need, then close and reopen this editor.';
    return;
  }
  const draft=structuredClone(documentState);
  const rows=sectionRows(draft,editor.type);
  const record={...fields,id:editor.id||crypto.randomUUID(),updated:new Date().toISOString()};
  if(editor.id) rows[rows.findIndex(row=>row.id===editor.id)]=record;
  else rows.push(record);
  $('#save-edit').disabled=true;
  $('#close-edit').disabled=true;
  $('#cancel-edit').disabled=true;
  message.textContent='';
  try{
    const response=await fetch('/api/workspace',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision,document:draft})});
    if(response.status===409){
      await loadStore();
      message.textContent='A newer revision was saved. Copy any draft text you need, then close and reopen this editor.';
      return;
    }
    if(!response.ok) throw new Error('Write failed');
    const saved=await response.json();
    revision=saved.revision;
    documentState=draft;
    setSync('Saved · revision '+revision);
    dialog.close();
    render();
    (matchingTrigger(editor.trigger)??main).focus();
  }catch{
    message.textContent='Saving could not be confirmed. Your draft is still here. Try again or copy the draft before reloading.';
  }finally{
    $('#save-edit').disabled=false;
    $('#close-edit').disabled=false;
    $('#cancel-edit').disabled=false;
  }
}

main.addEventListener('click',event=>{
  const button=event.target.closest('[data-edit]');
  if(button) openEditor(button);
});
main.addEventListener('input',event=>{
  if(event.target.id==='decision-search'){
    decisionFilter.query=event.target.value;
    renderDecisionList();
  }
});
main.addEventListener('change',event=>{
  if(event.target.id==='decision-scope') decisionFilter.scope=event.target.value;
  else if(event.target.id==='decision-status') decisionFilter.status=event.target.value;
  else return;
  renderDecisionList();
});
dialog.addEventListener('cancel',event=>{
  if($('#save-edit').disabled) event.preventDefault();
});
dialog.addEventListener('close',()=>{
  const original = activeEditor?.trigger;
  if(original) (matchingTrigger(original)??main).focus();
  activeEditor=undefined;
});
$('#close-edit').addEventListener('click',()=>dialog.close());
$('#cancel-edit').addEventListener('click',()=>dialog.close());
form.addEventListener('submit',save);
$('#export').addEventListener('click',()=>{
  if(!loaded) return;
  const url=URL.createObjectURL(new Blob([JSON.stringify({schema:1,revision,document:documentState},null,2)],{type:'application/json'}));
  const anchor=document.createElement('a');
  anchor.href=url;
  anchor.download='mapable-variant-studio-r'+revision+'.json';
  anchor.click();
  window.setTimeout(()=>URL.revokeObjectURL(url),1000);
});
window.addEventListener('hashchange',()=>route(true));
route();
loadStore();
