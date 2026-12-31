'use strict';
const Barcode = (()=>{
  // Keep supplier corrections separate from the fields printed on the label.
  const fields={'240':'(240) Product ref','01':'(01) GTIN','241':'(241) Customer code','243':'(243) Packaging','ref':'Supplier ref','raw':'Whole barcode'};
  const standard=['240','01','241'];
  const defaults={mode:'auto',preferred:'240',fallback:'01',enabled:true,warn:true,profiles:{}};
  const conditions={starts:'Lot starts with',ends:'Lot ends with',contains:'Lot contains',lot:'Lot equals',
    gtin:'GTIN equals',text:'Barcode contains',length:'Barcode length',mask:'Barcode format',missing:'Field is missing',always:'Any scan'};
  const operations={keep:'Use as read',strip:'Remove prefix',slice:'Extract range',fixed:'Replace code'};
  const settings=()=>({...defaults,...db.settings?.scanning});
  const blank=()=>({source:'auto',keys:[],rules:[]});
  const profile=(cfg,id)=>Object.hasOwn(cfg.profiles,id)?cfg.profiles[id]:blank();
  const unique=values=>[...new Set(values.filter(Boolean))];
  const same=(a,b)=>!!normRef(a)&&normRef(a)===normRef(b);
  const indexed=(it,v)=>codes(it).some(c=>same(c,v));
  const learned=(pr,k,v)=>pr.keys.some(x=>(k==='raw'||x.field===k||x.field==='raw')&&same(x.value,v));
  const upper=v=>String(v||'').trim().toUpperCase();
  function decode(raw){
    const original=String(raw||'').trim(),p=parseScan(original);
    const values={'01':p.gtin,'240':p.gsi240,'241':p.gsi241,'243':p.gsi243,raw:original.replace(/^\][A-Za-z]\d/,'')};
    if(p.ref&&!standard.some(k=>values[k]===p.ref)&&p.ref!==p.gsi243)values.ref=p.ref;
    if(p.lot===original.replace(/\x1d/g,'')&&(p.gtin||p.gsi240||p.gsi241||p.gsi243||exactCode(original)))p.lot='';
    return {p,values,original};
  }
  function matches(rule,{values:v,p}){
    const x=upper(rule.value),lots=unique([p.rawLot,p.lot]).map(upper),raw=upper(v.raw);
    if(rule.when==='always')return true;
    if(!x)return false;
    switch(rule.when){
      case 'starts':return lots.some(lot=>lot.startsWith(x));
      case 'ends':return lots.some(lot=>lot.endsWith(x));
      case 'contains':return lots.some(lot=>lot.includes(x));
      case 'lot':return lots.includes(x);
      case 'gtin':return x===v['01'];
      case 'text':return raw.includes(x);
      case 'length':return raw.length===Number(x);
      case 'mask':return raw.length===x.length&&[...x].every((c,i)=>c==='?'||(c==='#'?/\d/.test(raw[i]):raw[i]===c));
      case 'missing':return !v[rule.value];
      default:return false;
    }
  }
  function transform(rule,values){
    const src=values[rule.field]||'';
    if(rule.op==='fixed')return rule.arg;
    if(!src)return '';
    if(rule.op==='strip')return upper(src).startsWith(upper(rule.arg))?src.slice(rule.arg.length):'';
    if(rule.op==='slice'){
      const start=Number(rule.arg)-1,end=start+Number(rule.count);
      return start>=0&&end<=src.length?src.slice(start,end):'';
    }
    return src;
  }
  // First matching lot rule, then other conditions, then the item's default.
  function extract(pr,label){
    for(const isLot of [true,false]){
      for(const rule of pr.rules){
        if(['starts','ends','contains','lot'].includes(rule.when)!==isLot||!matches(rule,label))continue;
        const value=transform(rule,label.values);
        if(value)return {field:rule.field,value,rule,priority:isLot?0:1};
      }
    }
    const value=label.values[pr.source];
    return value?{field:pr.source,value,priority:1}:null;
  }
  function resolve(raw,cfg=settings(),items=db.items){
    const label=decode(raw),{p,values:v,original}=label;
    const order=unique([cfg.preferred,cfg.fallback,...(cfg.mode==='auto'?[...standard,'243','ref']:[])]);
    const chosen=order.find(k=>v[k]);
    const supplier=PRODUCT_CATALOG_ALIASES[p.gtin]||original.match(EI_REF_RE);
    const suggested=cfg.mode==='auto'&&supplier?p.ref:(v[chosen]||(cfg.mode==='auto'?p.ref:''));
    const candidates=[];
    const available=unique(['raw',...order,...standard,'243','ref']).filter(k=>v[k]);
    for(const it of items){
      const pr=cfg.enabled&&Object.hasOwn(cfg.profiles,it.id)?cfg.profiles[it.id]:null;
      const found=available.filter(k=>indexed(it,v[k])||(pr&&learned(pr,k,v[k])));
      const specific=pr&&extract(pr,label);
      const add=(field,value,rank,why)=>candidates.push({it,field,value,rank,why});
      if(specific){
        const {field,value,rule,priority}=specific;
        // Generic conditions alone cannot map unrelated labels to a constant.
        const identified=found.length||['gtin','text','mask'].includes(rule?.when);
        const linked=indexed(it,value)||learned(pr,'raw',value);
        const applies=rule?.op==='fixed'?linked&&identified:linked||found.length;
        if(applies){
          add(field,value,priority,rule?'Custom rule':fields[field]);
          continue;
        }
      }
      if(!found.length)continue;
      const field=found.find(k=>v[k]===suggested)||found[0];
      add(field,v[field],2,fields[field]);
    }
    candidates.sort((a,b)=>a.rank-b.rank||Number(b.value===suggested)-Number(a.value===suggested));
    const ref=candidates[0]?.value||suggested||'';
    if(!candidates.length&&original){
      for(const it of items){
        if([it.name,it.id,bulkItemLabel(it)].some(x=>upper(x)===upper(original))){
          candidates.push({it,field:'raw',value:original,rank:3,why:'Item name'});
        }
      }
    }
    if(!candidates.length&&ref&&cfg.warn){
      for(const it of items){
        const score=Math.max(refScore(ref,it.catalog),refScore(ref,it.gtin));
        if(score>=55)candidates.push({it,field:chosen,value:ref,rank:4,score,why:'Similar code'});
      }
      candidates.sort((a,b)=>b.score-a.score);
      candidates.splice(5);
    }
    const uncertain=candidates.length>1||candidates[0]?.rank===4;
    return {...label,ref,candidates,uncertain,hit:uncertain?null:candidates[0]?.it};
  }

  // No form changes or queued transactions until a conflict is resolved.
  function use(raw,receive,{target,report=message=>toast(message,false,{title:'Check barcode'})}={}){
    if($('#confirmModal.open'))return;
    const result=resolve(raw),{p,candidates,uncertain,ref}=result;
    const accept=match=>{
      if(target&&match?.it.id!==target&&(match||ref||p.ref||p.gtin))return report('Product code mismatch. Check the selected reagent.');
      const hit=match?.it;
      const wholeLabelAsLot=hit&&same(p.lot,result.values.raw);
      receive({...p,ref:match?.value||ref,lot:wholeLabelAsLot?'':p.lot},hit);
    };
    if(!uncertain)return accept(candidates[0]);
    const approximate=candidates[0].rank===4;
    const options=candidates.map(({it,why,value},i)=>`<label class="bcChoice">
      <input type="radio" name="scanMatch" value="${i}" ${target&&it.id!==target?'disabled':''}>
      <span><strong>${esc(it.name)}</strong><small>${esc(catOf(it))} · ${esc(it.catalog||'No catalog no.')} · ${esc(why)} ${esc(value)}</small></span></label>`).join('');
    if(target&&!candidates.some(c=>c.it.id===target))return report('Product code mismatch. Check the selected reagent.');
    confirmAction(approximate?'Check similar codes':'Choose the matching reagent',
      approximate?'No exact match. Check the label before continuing.':'This barcode identifies more than one reagent. Check the label and select the correct item.',
      ()=>{const choice=$('#cfExtra input[name=scanMatch]:checked');if(choice)accept(candidates[+choice.value])},options);
    $('#cfOk').disabled=true;
    $('#cfOk').textContent='Use selected item';
    for(const radio of $$('#cfExtra input[name=scanMatch]'))radio.onchange=()=>$('#cfOk').disabled=false;
    $('#cfCancel').focus();
  }

  const options=(map,selected)=>Object.entries(map).map(([key,label])=>
    `<option value="${esc(key)}" ${key===selected?'selected':''}>${esc(label)}</option>`).join('');
  const idFields=Object.fromEntries(standard.map(k=>[k,fields[k]]));
  const locked=()=>!accessState||(!accessState.admin&&accessState.locked.includes('scanning'));
  const allowed=()=>st.owned&&!locked();
  const configured=pr=>pr.source!=='auto'||pr.keys.length||pr.rules.length;
  const summary=pr=>[pr.rules.length?`${pr.rules.length} rule${pr.rules.length===1?'':'s'}`:'',pr.keys.length?`${pr.keys.length} taught`:'',fields[pr.source]].filter(Boolean).join(' · ')||'Automatic';
  const displayFields=label=>{
    const {values:v,p}=label;
    const keys=[...standard,'243','ref'].filter(k=>v[k]);
    if(!keys.length||(!p.gtin&&!p.gsi240&&!p.gsi241))keys.push('raw');
    return keys;
  };
  const lotInfo=p=>[p.lot&&`Lot ${p.lot}`,p.exp&&`Exp. ${fmt(p.exp)}`,p.serial&&`Serial ${p.serial}`].filter(Boolean).join(' · ');
  function resultText(result){
    const {candidates,hit,ref}=result;
    if(hit)return `${hit.name} · ${candidates[0].why} → ${ref}`;
    if(candidates.length)return (candidates[0].rank===4?'Similar codes':'Confirmation needed')+' · '+candidates.map(c=>`${c.it.name} (${c.value})`).join(' / ');
    return ref?`No match for ${ref}`:'No matching product code';
  }
  function testSettings(){
    const raw=$('#bcTest').value.trim(),out=$('#bcOutput');
    if(!raw){out.replaceChildren();return}
    const result=resolve(raw,readSettings());
    out.innerHTML=`<div class="bcSample"><strong>${esc(resultText(result))}</strong>${displayFields(result).map(k=>`<div class="bcLine"><span>${fields[k]}</span><b>${esc(result.values[k])}</b></div>`).join('')}<small>${esc(lotInfo(result.p))}</small></div>`;
  }
  function readSettings(){
    return {...settings(),mode:$('#bcMode').value,preferred:$('#bcPreferred').value,fallback:$('#bcFallback').value,
      enabled:$('#bcEnabled').checked,warn:$('#bcWarn').checked};
  }
  function showSettings(cfg){
    $('#bcMode').value=cfg.mode;
    $('#bcPreferred').innerHTML=options(idFields,cfg.preferred);
    $('#bcFallback').innerHTML=options({...idFields,'':'None'},cfg.fallback);
    $('#bcEnabled').checked=cfg.enabled;
    $('#bcWarn').checked=cfg.warn;
    testSettings();
  }
  function updateAccess(){
    const message=locked()?'Sign in as an admin to edit barcode recognition.':!st.owned?'Enable editing to save barcode rules.':'';
    $('#bcLock').textContent=message;
    $('#bcDefaults').inert=$('#bcConfig').inert=!allowed();
    $('#bcBatchOpen').disabled=!allowed()||!db.items.length;
    $('#bcBatchOpen').title=message||'Edit barcode rules for whole categories';
    if(!allowed())$('#bcBatchModal').classList.remove('open');
    $('#bcHint').textContent=message||(!settings().enabled?'Reagent rules are off in Settings. Testing still previews them.':
      'Scan above to teach a code. Lot rules run first, then other rules from top to bottom.');
    if($('#bcSample [data-teach]'))$('#bcSample [data-teach]').disabled=!allowed();
    if(dirtySettings&&!allowed()){
      dirtySettings=false;
      showSettings(settings());
    }
  }
  function manage(){
    const cfg=settings(),q=upper($('#bcFilter').value);
    const all=db.items.map(it=>({it,pr:profile(cfg,it.id)}));
    $('#bcCount').textContent=`· ${all.filter(x=>configured(x.pr)).length} configured`;
    const list=all.filter(({it,pr})=>upper([it.name,catOf(it),...codes(it),...pr.keys.map(x=>x.value)].join(' ')).includes(q))
      .sort((a,b)=>Number(!!configured(b.pr))-Number(!!configured(a.pr))||a.it.name.localeCompare(b.it.name));
    $('#bcItems').innerHTML=list.map(({it,pr})=>`<button type="button" data-bc-id="${esc(it.id)}" class="bcLine">
      <span>${esc(it.name)} <small>${esc(it.catalog)}</small></span><small>${esc(summary(pr))} ›</small></button>`).join('')||'<small class="muted">No matching reagents</small>';
  }
  let dirtySettings=false;
  function refresh(){
    if(!dirtySettings)showSettings(settings());
    manage();updateAccess();
  }
  async function saveSettings(){
    if(!allowed())return;
    const next={...db,settings:{...db.settings,scanning:readSettings()}};
    if(await saveStaged(next)){
      dirtySettings=false;refresh();
      toast('Scanning settings saved',false,{icon:'ok'});
    }
  }

  let draft=blank(),sample=null,autoFilled='',originalDraft='';
  function reset(it){
    draft=structuredClone(profile(settings(),it?.id));
    originalDraft=JSON.stringify(draft);
    sample=null;autoFilled='';
    $('#bcSample').hidden=true;
    $('#bcSample').replaceChildren();
    $('#bcPreview').replaceChildren();
    $('#bcEditor').open=false;
    $('#bcEditor').scrollTop=0;
    $('.bcIdentity details').open=false;
    $('#bcSource').innerHTML=options({auto:'Automatic',...fields},draft.source);
    drawRules();drawKeys();updateAccess();
    $('#catModal>.modal').scrollTop=0;
  }
  function mark(){
    $('#bcBadge').textContent=summary(draft);
    dirtyDialogs.add($('#catModal'));
    if(sample)preview();
  }
  function drawKeys(){
    $('#bcBadge').textContent=summary(draft);
    $('#bcKeys').innerHTML=draft.keys.map(({field,value},i)=>`<button type="button" class="btn small" data-forget="${i}" title="Forget ${esc(value)}">${esc(fields[field])} · ${esc(value)} ×</button>`).join('');
  }
  function preview(){
    if(!sample)return;
    const {original}=sample,id=$('#cId').value||'new';
    const it={...item(id),id,name:$('#cName').value||'New item',catalog:$('#cCatalog').value,aliases:$('#cAliases').value.split(/[,;]/).map(s=>s.trim())};
    const cfg=settings(),items=[...db.items.filter(x=>x.id!==id),it];
    const result=resolve(original,{...cfg,enabled:true,profiles:{...cfg.profiles,[id]:draft}},items);
    const specific=extract(draft,sample);
    $('#bcPreview').textContent=(specific&&result.ref!==specific.value?`Extracted ${specific.value} · `:'')+resultText(result);
  }
  function fillCatalog(value){
    const el=$('#cCatalog');
    if(!el.value.trim()||autoFilled&&el.value===autoFilled){
      el.value=autoFilled=value;
      checkDupCatalog();
    }
  }
  function sampleScan(){
    const input=$('#catScan'),raw=input.value.trim();
    if(!raw)return;
    input.value='';
    const result=sample=resolve(raw);
    const {values:v,p}=result,keys=displayFields(result);
    const chosen=extract(draft,result);
    const ref=chosen?.value||result.ref;
    const selected=keys.find(k=>v[k]===ref)||keys[0];
    const box=$('#bcSample');
    $('#bcEditor').open=true;
    box.hidden=false;
    box.innerHTML=`<strong>Scan and teach</strong>
      ${keys.map(k=>`<label class="bcChoice"><input name="bcPick" type="radio" value="${k}" ${selected===k?'checked':''}><span>${fields[k]}<small>${esc(v[k])}</small></span></label>`).join('')}
      ${lotInfo(p)?`<small>${esc(lotInfo(p))}</small>`:''}
      <div class="bcLine"><small>${$('#cId').value?'Existing catalog number stays the same.':'Choose a field for this item.'}</small><button type="button" data-teach class="btn small" ${allowed()?'':'disabled'}>Remember selected code</button></div>`;
    if(!result.uncertain&&ref)fillCatalog(ref);
    $('#catScanResult').textContent=result.uncertain?'Check the matching reagents below before saving.':'';
    preview();
  }
  function teach(){
    if(!sample||!allowed())return;
    const field=$('#bcSample input:checked').value,value=sample.values[field];
    const cfg=settings();
    const other=db.items.find(it=>it.id!==$('#cId').value&&(indexed(it,value)||learned(profile(cfg,it.id),'raw',value)));
    if(other)return toast(`Code already belongs to ${other.name}`,false,{title:'Check barcode'});
    if(!normRef(value))return toast('Choose a product identifier.');
    if(!learned(draft,field,value))draft.keys.push({field,value});
    draft.source=$('#bcSource').value=field;
    fillCatalog(value);
    drawKeys();mark();
    $('#bcSample [data-teach]').textContent='Added · save item';
  }
  function ruleHTML(rule,index,bulk=false){
    const {when,value,field,op,arg,count}=rule;
    const input=(key,val,label,type='text')=>`<label>${label}<input data-key="${key}" type="${type}" value="${esc(val)}" ${type==='number'?'min="1" step="1"':''}></label>`;
    const select=(key,val,label,map)=>`<label>${label}<select data-key="${key}">${options(map,val)}</select></label>`;
    return `<div class="bcRule" data-index="${index}">
      <div class="bcLine"><strong>Rule ${index+1}</strong>
        ${index?'<button type="button" class="btn small" data-bc-action="up" aria-label="Move rule up">↑</button>':''}
        <button type="button" class="btn small" data-bc-action="remove">Remove</button>
      </div>
      <div class="bcPair">${select('when',when,'When',conditions)}
        ${when==='always'?'':when==='missing'?select('value',value,'Field',idFields):input('value',value,when==='mask'?'# digit · ? any character':'Value',when==='length'?'number':'text')}</div>
      <div class="bcPair">${op==='fixed'?'':select('field',field,'Read',fields)}${select('op',op,'Action',bulk?sharedOperations:operations)}</div>
      ${op==='keep'?'':`<div class="bcPair">${input('arg',arg,op==='strip'?'Prefix':op==='slice'?'Start at (first = 1)':'Catalog number or alias',op==='slice'?'number':'text')}${op==='slice'?input('count',count,'Character count','number'):''}</div>`}
      ${op==='fixed'?'<small>Use a code for this reagent. Match by GTIN, barcode text or format, or include a known product identifier.</small>':''}
    </div>`;
  }
  // A fixed replacement is a specific item's code, never a category-wide value.
  const sharedOperations=Object.fromEntries(Object.entries(operations).filter(([key])=>key!=='fixed'));
  function drawRules(){
    $('#bcRules').innerHTML=draft.rules.map((r,i)=>ruleHTML(r,i)).join('');
  }
  function invalidRule(rules,targets=[]){
    const positive=n=>/^[1-9]\d*$/.test(n);
    return rules.findIndex(r=>
      (r.when!=='always'&&!r.value.trim())||(r.when==='length'&&!positive(r.value))||
      (r.when==='gtin'&&!/^\d{14}$/.test(r.value))||(r.op!=='keep'&&!r.arg.trim())||
      (r.op==='slice'&&(!positive(r.arg)||!positive(r.count)))||
      (r.op==='fixed'&&!targets.some(c=>same(r.arg,c))));
  }
  function validate(id,catalog,aliases){
    if(JSON.stringify(draft)===originalDraft)return true;
    if(!allowed()){toast('Sign in as an admin to save these rules.');return false}
    const bad=invalidRule(draft.rules,[catalog,item(id)?.gtin,...aliases,...draft.keys.map(k=>k.value)]);
    if(bad<0)return true;
    $('#bcEditor').open=true;
    $('#bcRules').children[bad].scrollIntoView({block:'center'});
    toast('Check the condition, action and target code.',false,{title:`Check rule ${bad+1}`});
    return false;
  }
  function withProfile(id){
    if(originalDraft===JSON.stringify(draft))return db.settings;
    const cfg=settings(),profiles={...cfg.profiles};
    if(configured(draft))profiles[id]=structuredClone(draft);
    else delete profiles[id];
    return {...db.settings,scanning:{...cfg,profiles}};
  }

  function init(){
    $('#bcDefaults').onchange=e=>{
      const pref=$('#bcPreferred'),fallback=$('#bcFallback');
      if(pref.value===fallback.value){
        const other=e.target===pref?fallback:pref;
        other.value=standard.find(k=>k!==pref.value);
      }
      dirtySettings=true;testSettings();
    };
    $('#bcSave').onclick=saveSettings;
    $('#bcReset').onclick=()=>{dirtySettings=true;showSettings(defaults)};
    $('#bcFilter').oninput=manage;
    $('#bcItems').onclick=e=>{
      const b=e.target.closest('[data-bc-id]');
      if(b){
        editCat(b.dataset.bcId);
        $('#bcEditor').open=true;
        if($('#bcTest').value.trim()){
          $('#catScan').value=$('#bcTest').value;
          sampleScan();
        }
        $('#bcEditor summary').focus();
      }
    };
    $('#bcRun').onclick=testSettings;
    $('#bcTest').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();testSettings();e.target.select()}};
    $('#bcTest').oninput=()=>$('#bcOutput').replaceChildren();
    $('#bcTry').onclick=()=>{
      if($('#catScan').value.trim())sampleScan();
      else if(sample)preview();
      else {$('#catScan').focus();toast('Scan a sample at the top of this form.')}
    };
    $('#bcSource').onchange=e=>{
      draft.source=e.target.value;
      if(sample&&sample.values[draft.source])fillCatalog(sample.values[draft.source]);
      mark();
    };
    $('#bcSample').onchange=e=>{
      if(e.target.name!=='bcPick')return;
      fillCatalog(sample.values[e.target.value]);
      $('#bcSample [data-teach]').textContent='Remember selected code';
      preview();
    };
    $('#bcSample').onclick=e=>{if(e.target.closest('[data-teach]'))teach()};
    $('#bcKeys').onclick=e=>{
      const b=e.target.closest('[data-forget]');
      if(!b)return;
      draft.keys.splice(+b.dataset.forget,1);
      drawKeys();mark();
    };
    bindRules($('#bcRules'),$('#bcAdd'),()=>draft.rules,drawRules,mark);
    initBatch();
    for(const input of $$('#cName,#cCatalog,#cAliases'))input.addEventListener('input',()=>{if(sample)preview()});
    $('#dashSearch').addEventListener('keydown',e=>{
      const raw=e.target.value.trim();
      if(e.key!=='Enter'||!raw)return;
      e.preventDefault();
      use(raw,(_,hit)=>{
        if(!hit)return;
        clearTimeout(_dashSearchT);
        e.target.value='';
        renderItems();
        openItem(hit.id);
      });
    });
  }
  function bindRules(box,add,getRules,draw,changed){
    add.onclick=()=>{
      getRules().push({when:'starts',value:'',field:'240',op:'keep',arg:'',count:''});
      draw();changed();
      box.lastElementChild.querySelector('input').focus();
    };
    box.onclick=e=>{
      const b=e.target.closest('[data-bc-action]');
      if(!b)return;
      const rules=getRules(),index=Number(b.closest('.bcRule').dataset.index),[rule]=rules.splice(index,1);
      if(b.dataset.bcAction==='up')rules.splice(index-1,0,rule);
      draw();changed();
    };
    box.oninput=e=>{
      const key=e.target.dataset.key;
      if(!key)return;
      const rule=getRules()[+e.target.closest('.bcRule').dataset.index];
      rule[key]=e.target.value;
      if(key==='when')rule.value=rule.when==='missing'?'240':'';
      if(key==='op'){rule.arg=rule.op==='fixed'?$('#cCatalog').value.trim():'';rule.count=''}
      if(key==='when'||key==='op')draw();
      changed();
    };
    box.onkeydown=e=>{
      if(e.key==='Enter'&&e.target.matches('input')){
        e.preventDefault();
        changed();
      }
    };
  }
  function initBatch(){
    const modal=$('#bcBatchModal'),form=$('#bcBatchForm'),list=$('#bcBatchCategories');
    const source=$('#bcBatchSource'),mode=$('#bcBatchMode'),box=$('#bcBatchRules'),add=$('#bcBatchAdd');
    const all=$('#bcBatchAll'),search=$('#bcBatchSearch'),info=$('#bcBatchInfo'),apply=$('#bcBatchApply');
    let rules=[];
    const editingRules=()=>['add','replace'].includes(mode.value);
    const draw=()=>box.innerHTML=editingRules()?rules.map((r,i)=>ruleHTML(r,i,true)).join(''):'';
    const shown=()=>[...list.querySelectorAll('label:not([hidden]) input')];
    const sameRule=(a,b)=>['when','value','field','op','arg','count'].every(k=>a[k]===b[k]);
    function describeRule(r){
      const value=r.when==='missing'?fields[r.value]:r.value;
      const read=r.op==='fixed'?r.arg:fields[r.field];
      const action=r.op==='strip'?' minus prefix '+r.arg:
        r.op==='slice'?' · characters '+r.arg+'–'+(+r.arg+Number(r.count)-1):'';
      return [conditions[r.when],value].filter(Boolean).join(' ')+' → '+read+action;
    }
    function describeChanges(before,next){
      const lines=[];
      if(before.source!==next.source)lines.push((fields[before.source]||'Automatic')+' → '+(fields[next.source]||'Automatic'));
      if(before.rules.length!==next.rules.length||before.rules.some((rule,i)=>!sameRule(rule,next.rules[i]))){
        for(const [label,pr] of [['Before',before],['After',next]]){
          lines.push(label+' · '+(pr.rules.map(describeRule).join(' / ')||'No custom rules'));
        }
      }
      return lines.map(line=>`<small>${esc(line)}</small>`).join('');
    }
    function filter(){
      const query=upper(search.value);
      for(const el of list.querySelectorAll('input'))el.closest('label').hidden=!upper(el.value).includes(query);
      const visible=shown();
      all.disabled=!visible.length;
      const deselect=visible.length&&visible.every(el=>el.checked);
      all.textContent=(deselect?'Deselect':'Select')+(query?' shown':' all');
      list.querySelector('small').hidden=!!visible.length;
    }
    function plan(){
      const selected=new Set([...list.querySelectorAll('input:checked')].map(el=>el.value));
      const cfg=settings(),profiles={...cfg.profiles},changes=[];
      let total=0,overwritten=0;
      for(const it of db.items){
        if(!selected.has(catOf(it)))continue;
        total++;
        const before=profile(cfg,it.id);
        const next={...before,source:source.value||before.source};
        if(mode.value==='clear')next.rules=[];
        if(mode.value==='replace')next.rules=rules;
        if(mode.value==='add')next.rules=[...rules,...before.rules.filter(old=>!rules.some(r=>sameRule(r,old)))];
        const different=before.rules.length!==next.rules.length||before.rules.some((r,i)=>!sameRule(r,next.rules[i]));
        if(!different&&before.source===next.source)continue;
        if(different&&before.rules.length&&['replace','clear'].includes(mode.value))overwritten++;
        if(configured(next))profiles[it.id]=structuredClone(next);
        else delete profiles[it.id];
        changes.push({it,before,next});
      }
      return {cfg:{...cfg,profiles},changes,total,overwritten,categories:selected.size};
    }
    function review(){
      const {cfg,changes,total,categories,overwritten}=plan();
      const bad=editingRules()?invalidRule(rules):-1;
      const error=!categories?'Choose one or more categories.':
        editingRules()&&!rules.length?'Add a rule to continue.':
        bad>=0?'Check the values in rule '+(bad+1)+'.':
        !source.value&&mode.value==='keep'?'Choose an identifier or change the custom rules.':
        !changes.length?'All selected reagents already match.':'';
      const scope=categories?`${categories} ${categories===1?'category':'categories'} · ${total} ${total===1?'reagent':'reagents'}`:'';
      const warning=overwritten?`Existing rules will change for ${overwritten}.`:'';
      info.textContent=[scope,error||warning,!cfg.enabled?'Reagent rules are currently off.':''].filter(Boolean).join(' · ');
      apply.disabled=!!error||!allowed();
      apply.textContent=apply.disabled?'Apply changes':`Apply to ${changes.length}`;
      $('#bcBatchChanges').hidden=!!error;
      $('#bcBatchCount').textContent=`Preview changes (${changes.length})`;
      $('#bcBatchPreview').innerHTML=error?'':changes.map(({it,before,next})=>`<div><strong>${esc(it.name)}</strong> · ${esc(catOf(it))}
        ${describeChanges(before,next)}</div>`).join('');
    }
    bindRules(box,add,()=>rules,draw,review);
    $('#bcBatchOpen').onclick=()=>{
      if(!allowed())return;
      rules=[];
      search.value='';
      source.innerHTML=options({'':'No change',auto:'Automatic',...fields},'');
      mode.value='keep';add.hidden=true;draw();
      const counts=new Map();
      for(const it of db.items)counts.set(catOf(it),(counts.get(catOf(it))||0)+1);
      list.innerHTML=distinctCategories().map(name=>`<label><input type="checkbox" value="${esc(name)}"><span>${esc(name)}</span><b class="muted">${counts.get(name)}</b></label>`).join('')+
        '<small class="muted" hidden>No matching categories</small>';
      $('#bcBatchChanges').open=false;
      search.dispatchEvent(new Event('input'));
      review();
      modal.classList.add('open');
      form.querySelector('.panel').scrollTop=list.scrollTop=0;
      search.focus();
    };
    search.oninput=filter;
    search.onkeydown=e=>{if(e.key==='Enter')e.preventDefault()};
    list.onchange=()=>{filter();review()};
    all.onclick=()=>{
      const visible=shown(),checked=!visible.every(el=>el.checked);
      for(const el of visible)el.checked=checked;
      filter();review();
    };
    source.onchange=review;
    mode.onchange=()=>{
      add.hidden=!editingRules();
      if(editingRules()&&!rules.length)add.click();
      else {draw();review()}
    };
    $('#bcBatchCancel').onclick=()=>modal.classList.remove('open');
    form.onsubmit=e=>{
      e.preventDefault();
      review();
      if(apply.disabled||form.inert||!modal.classList.contains('open'))return;
      const {cfg,changes,overwritten}=plan();
      const save=async()=>{
        if(!allowed()||!modal.classList.contains('open')||form.inert)return;
        form.inert=true;
        try{
          if(await saveStaged({...db,settings:{...db.settings,scanning:cfg}})){
            modal.classList.remove('open');
            refresh();
            if(dirtySettings)testSettings();
            toast(`Updated scanning for ${changes.length} ${changes.length===1?'reagent':'reagents'}`,false,{icon:'ok'});
          }
        }finally{form.inert=false}
      };
      if(overwritten)confirmAction('Change existing rules?',`This will ${mode.value==='clear'?'remove':'replace'} custom rules for ${overwritten} of ${changes.length} affected reagents. Taught codes will stay unchanged.`,save);
      else save();
    };
  }
  return {init,resolve,use,refresh,updateAccess,reset,validate,withProfile,sampleScan};
})();
