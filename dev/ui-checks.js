// DOM checks for the Inventory UI, run inside the preview page:
//   (await import('/dev/ui-checks.js?' + Date.now())).run('toolbar')
// Each group returns [{name, pass, detail?}]. run() with no group runs all.

const $ = s => document.querySelector(s);
const tick = () => new Promise(r => setTimeout(r, 30));
async function waitForWrite(){
  for(let i=0;i<100;i++){
    await tick();
    if(!$('#main').inert&&!$('#scReviewForm').inert)return;
  }
  throw Error('Pending backup or save did not finish');
}

function check(out, name, pass, detail) {
  out.push(detail === undefined ? { name, pass: !!pass } : { name, pass: !!pass, detail: String(detail) });
}

const groups = {
  async trends(out){
    const original=db,key=localKey('hideCharts'),previous=localStorage.getItem(key);
    const button=$('#dashChartsToggle'),hidden=$('#dashboard').classList.contains('chartsOff');
    try{
      go('dashboard');setDashboardCharts(true);
      const height=$('#items').clientHeight;
      button.click();
      const pane=$('#dashboard .dashCardsPane');
      await Promise.all(pane.getAnimations().map(a=>a.finished));
      check(out,'Collapsed drawer handle sits at dashboard bottom',Math.abs(button.getBoundingClientRect().bottom-$('#dashboard').getBoundingClientRect().bottom)<2);
      check(out,'Hide charts expands item area',$('#dashCharts').inert&&$('#items').clientHeight>height&&localStorage.getItem(key)==='1');
      go('charts');await tick();
      check(out,'Charts tab remains usable',$('#chartsHost .dashPanels').offsetHeight>0);
      go('dashboard');button.click();await tick();
      check(out,'Show restores dashboard charts',$('#dashCharts .dashPanels').offsetHeight>0&&button.getAttribute('aria-expanded')==='true');
      const sample={id:'sample',name:'Sample',reorder:5};
      db={...db,items:[sample],transactions:['2001-01-01',today(),''].map((exp,i)=>({
        itemId:'sample',id:String(i),type:'in',qty:i+1,exp,date:today()
      }))};
      reindex();
      const d=trendData(sample,'2000-01-01',today()),list=document.createElement('div');
      check(out,'Usable includes today but excludes expired',d.total===6&&d.available===5&&d.points.length===1&&d.points[0].value===6&&d.state==='Low');
      renderTrendsInto(list,[sample]);
      check(out,'Trend includes par line and period control',list.querySelector('.trendPlot path[stroke-dasharray]')&&list.querySelectorAll('button[data-months]').length===4);
      const plot=list.querySelector('.trendPlot');
      plot.getBoundingClientRect=()=>({left:0,width:100});
      inspectTrend(plot,{clientX:100});
      check(out,'Hover reports the closing quantity for today',list.querySelector('.reading').textContent===fmt(today())+' · 6 units');
      inspectTrend(plot,{clientX:0});
      check(out,'Hover before the first receipt shows no data',list.querySelector('.reading').textContent.endsWith('No data'));
      db.transactions=db.transactions.slice(0,1);reindex();
      renderTrendsInto(list,[sample]);
      check(out,'Expired-only stock has no quick logout',!list.querySelector('.logoutBtn')&&list.querySelector('.trendState').textContent==='Expired');
    }finally{
      db=original;reindex();setDashboardCharts(!hidden);
      if(previous===null)localStorage.removeItem(key);else localStorage.setItem(key,previous);
      render();
    }
  },
  async accessControls(out){
    const state=accessState;
    const tab=$('#rightViewTabs [data-right-view=historyView]');
    const visible=!tab.hidden;
    try{
      showScanHistory(false);
      check(out,'Optional scan history hides without affecting main history',tab.hidden&&tab.disabled&&!!$('nav [data-v=activity]'));
      showScanHistory(true);
      check(out,'Scan history can be enabled',!tab.hidden&&!tab.disabled);
      check(out,'Count follows History',$('nav [data-v=activity]').nextElementSibling.id==='navCount');
      const standard={user:'Sample',admin:false,locked:['name','delete','timeout','order']};
      displayAccess(standard);
      check(out,'Standard access respects selected restrictions',$('#deleteAll').disabled&&$('.nameSaveRow').inert&&$('#qlMode').inert&&!$('#restoreBtn').disabled);
      check(out,'Appearance remains available',!$('#themeGrid').closest('[inert]'));
      displayAccess({...standard,admin:true,accounts:[]});
      check(out,'Admin can manage Windows users and permission locks',!$('#adminManage').hidden&&!$('#deleteAll').disabled&&$('#adminAdd').textContent.includes('Sample')&&$('#accessLocks input[value=name]').checked);
    }finally{
      showScanHistory(visible);
      if(state)displayAccess(state);
    }
  },
  async stablePages(out) {
    const bar=document.createElement('div');
    bar.className='pager';
    document.body.append(bar);
    try {
      const draw=p=>renderPager(bar,1250,p,10,draw);
      const positions=()=>[...bar.children].map(b=>b.getBoundingClientRect().left).join();
      draw(1);
      const first=positions();
      draw(101);
      check(out,'Pager slots stay fixed at triple digits',first===positions());
      bar.lastElementChild.click();
      check(out,'Last page keeps controls anchored',first===positions()&&bar.querySelector('input').value==='125');
      bar.firstElementChild.click();
      check(out,'First page returns to start',bar.querySelector('input').value==='1');
      const field=bar.querySelector('input');
      field.focus();
      field.value='77';
      field.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'}));
      check(out,'Jump to page by number',bar.querySelector('input').value==='77'&&first===positions());
    } finally { bar.remove() }
  },
  async pageDisplay(out) {
    const host=document.createElement('div');
    host.style.cssText='position:fixed;top:0;left:0;width:960px';
    host.innerHTML='<div style="height:160px;overflow:auto"><table><tbody id="testListing"></tbody></table></div><div class="pager"></div>';
    document.body.append(host);
    const key=localKey('testListingDisplay'),body=host.querySelector('tbody'),wrap=host.firstChild;
    const rows=Array.from({length:500},(_,i)=>i);
    let page=1;
    const draw=()=>mountListing(body,rows,page,6,p=>page=p,draw,i=>`<tr><td>${i}</td></tr>`,'');
    const choose=selector=>{
      host.querySelector('.displayButton').click();
      document.querySelector('.displayMenu:popover-open '+selector).click();
    };
    try{
      draw();
      check(out,'Detailed rows default to paging',body.rows.length===6);
      choose('[value=compact]');
      check(out,'Compact display places items side by side',body.rows[0].offsetTop===body.rows[1].offsetTop);
      choose('[type=checkbox]');
      wrap.scrollTop=wrap.scrollHeight;
      wrap.onscroll();
      check(out,'Continuous display reaches the last item',page>1&&body.lastElementChild.textContent==='499');
      choose('[value=detail]');
      check(out,'Continuous scrolling is independent of layout',wrap.classList.contains('continuousListing')&&!wrap.classList.contains('compactListing'));
    }finally{host.remove();localStorage.removeItem(key)}
  },
  async titleControls(out) {
    check(out,'Native context menu suppressed on text fields and background',
      [document.body,$('#dashSearch')].every(el=>!el.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,button:2}))));
    const root = document.documentElement, saved = {...root.dataset};
    const owned = st.owned, status = $('#saveState').textContent;
    try {
      saveIndicator('');
      check(out, 'No reserved space for save confirmation', !$('#saveState').offsetWidth);
      for (const {id: family} of FAMILIES) {
        root.dataset.family = family;
        const measure = editing => {
          st.owned = editing;
          statusUI();
          const btn = $(editing ? '#stop' : '#edit');
          const gap = btn.getBoundingClientRect().left - $('#bell').getBoundingClientRect().right;
          return [btn.offsetWidth, btn.offsetHeight, Math.round(gap / (btn.getBoundingClientRect().width / btn.offsetWidth)), btn.scrollWidth <= btn.clientWidth];
        };
        const a = measure(false), b = measure(true);
        check(out, family + ' keeps edit controls aligned beside the bell',
          a.join() === b.join() && b[0] > 0 && b[2] >= 0 && b[2] <= 8 && b[3], [a,b]);
      }
    } finally {
      Object.assign(root.dataset, saved);
      st.owned = owned;
      statusUI();
      saveIndicator(status);
    }
  },
  async safeguards(out) {
    const saved={db,st,scCounts,scUndoStack,scDraftTs,lotDraft,batchQueue,batchToken,batchReady};
    const original={save:desk.save,snapshot:desk.snapshot,restore:desk.restore};
    const draft=localStorage.getItem(SC_DRAFT_KEY);
    let writes=0;
    try{
      st={...st,owned:true,dataFile:'preview-'+uid()};
      desk.save=async()=>{writes++;return {ok:true}};
      desk.snapshot=async()=>({ok:true});
      db={items:[{id:'kit',name:'Kit',catalog:'ABC',aliases:['BOX-111','PACK-222']}],
        settings:{},catalogLog:[],transactions:['A','B'].map((lot,i)=>({
          id:'in'+i,itemId:'kit',type:'in',lot,exp:i?'2099-01-01':'2000-01-01',qty:5,date:'2024-01-01',ts:i+1}))};
      reindex();scCounts={};lotDraft={};scUndoStack=[];
      check(out,'Packaging codes resolve to one item',Barcode.resolve('box111').hit===item('kit')&&findBulkItem('PACK-222')===item('kit'));
      check(out,'Physical and usable stock differ',bal('kit')===10&&usable('kit')===5);
      await logOutOne('kit','in0');
      check(out,'Expired quick log-out blocked',!writes&&db.transactions.length===2);
      batchReady=true;batchToken='';
      batchQueue=[{key:uid(),dir:'out',itemId:'kit',entryId:'in0',lot:'A',qty:2,exp:'2000-01-01'}];
      cacheBatch();batchQueue=[];recoverBatch();
      check(out,'Batch recovers with expiry protection',batchQueue[0]?.qty===2&&batchIssues().some(x=>x.includes('expired')));
      batchQueue=[];db.transactions[0].batchToken=batchToken;recoverBatch();
      check(out,'Posted batch cannot resume',!batchQueue.length);
      go('stockcount');
      check(out,'Separate by lot defaults on',$('#scSplit').checked);
      const lotInputs=()=>Array.from(document.querySelectorAll('#scBody tr[data-group] .scCountInput'));
      const enterLot=(i,n)=>{
        const el=lotInputs()[i];el.focus();el.value=n;
        el.dispatchEvent(new Event('input',{bubbles:true}));el.blur();
      };
      check(out,'Separate lot balances',lotInputs().length===2);
      const firstLot=lotInputs()[0].closest('tr');
      check(out,'Lot and expiry have separate columns',firstLot.cells.length===8&&
        firstLot.cells[3].textContent===firstLot.dataset.lot&&firstLot.cells[4].textContent===fmt(firstLot.dataset.exp));
      enterLot(0,3);
      lotDraft={};scRestoreDraft();renderStockCount();
      check(out,'Partial lot draft resumes with blank untouched',lotInputs()[0].value==='3'&&lotInputs()[1].value===''&&scCounts.kit===undefined);
      enterLot(1,7);
      check(out,'Inline offsetting lot counts',scCounts.kit===10&&lotDiff('kit'));
      scFillSheet(scVisibleItems());
      check(out,'Separate lot sheet', $('#scSheet').tBodies[0].rows.length===2);
      check(out,'Lot and expiry print with split rows',$('#scSheet').tBodies[0].rows[0].cells[2].textContent===firstLot.dataset.lot);
      $('#scUndo').click();
      check(out,'Undo restores partial lot count',lotInputs()[1].value===''&&lotInputs()[0].value==='3');
      scClear();countLots('kit');
      Array.from(document.querySelectorAll('#cfExtra input')).forEach((el,i)=>{
        el.value=[3,7,0][i];el.dispatchEvent(new Event('input',{bubbles:true}));
      });
      $('#cfOk').click();
      check(out,'Offsetting lot differences survive a matching total',scCounts.kit===10&&scChanges().length===1);
      $('#scApply').click();
      check(out,'Review shows both lot adjustments',scReviewChanges.length===2);
      desk.snapshot=async()=>({ok:false,error:'Offline'});
      $('#scReviewForm').requestSubmit();await tick();
      check(out,'Failed backup stops count and retains draft',!writes&&scCounts.kit===10);
      desk.snapshot=async()=>({ok:true});
      $('#scReviewForm').requestSubmit();await tick();
      check(out,'Lot movements reconcile without changing total',writes===1&&bal('kit')===10&&usable('kit')===7);
      countLots('kit');
      const grouped=document.querySelectorAll('#cfExtra input');
      check(out,'Repeated receipts share one quantity per lot and expiry',grouped.length===3);
      grouped.forEach((el,i)=>{
        el.value=[3,4,3][i];el.dispatchEvent(new Event('input',{bubbles:true}));
      });
      $('#cfOk').click();$('#scApply').click();
      check(out,'New lot and shortage appear together',scReviewChanges.some(x=>x.newLot)&&scReviewChanges.some(x=>x.delta===-3));
      closeScReview();scClear();
      $('#healthCheck').click();
      check(out,'Health check is read only',!_cfCb&&writes===1);
      $('#cfOk').click();
      desk.restore=async()=>({ok:true,path:'Test',data:{items:[],transactions:[]}});
      await $('#restoreBtn').onclick();
      check(out,'Restore preview precedes writing',!!$('#confirmModal.open')&&writes===1);
      $('#cfCancel').click();
    }finally{
      closeScReview();$('#cfCancel').click();localStorage.removeItem(localKey('batch'));
      Object.assign(desk,original);
      ({db,st,scCounts,scUndoStack,scDraftTs,lotDraft,batchQueue,batchToken,batchReady}=saved);
      if(draft===null)localStorage.removeItem(SC_DRAFT_KEY);else localStorage.setItem(SC_DRAFT_KEY,draft);
      reindex();render();go('dashboard');
    }
  },
  async smoke(out) {
    check(out, '#items exists', $('#items'));
    check(out, 'window.desk defined', typeof window.desk === 'object');
    check(out, 'Navigation text is not selectable', getComputedStyle($('#navCount .navLbl')).userSelect === 'none');
    check(out, 'Search text remains editable', getComputedStyle($('#scSearch')).userSelect === 'text');
    const root = document.documentElement, previous = root.dataset.family;
    try {
      for (const {id} of FAMILIES) {
        root.dataset.family = id;
        check(out, id + ' window buttons use arrow cursors', [...document.querySelectorAll('.winBtn,.winBtn *')]
          .every(el => getComputedStyle(el).cursor.endsWith('default')));
        if(id==='genshin')check(out,'Genshin cursor on every resize edge and corner',
          [...document.querySelectorAll('.wres')].every(el=>getComputedStyle(el).cursor.includes('gi_arrow.cur')));
      }
    } finally { root.dataset.family = previous; }
  },

  async undoTimer(out) {
    const root=document.documentElement, old=root.dataset.graphics;
    try {
      root.dataset.graphics='low';
      toast('Timer check',true,{onUndo:()=>{}});
      const width=()=>$('#tbar').getBoundingClientRect().width;
      const first=width();
      await new Promise(r=>setTimeout(r,200));
      check(out,'Undo timer is visible and shrinking before hover',first>width()&&width()>0);
      $('#toast').dispatchEvent(new MouseEvent('mouseenter'));
      await tick();
      const paused=width();
      await tick();
      check(out,'Undo pauses on hover',paused===width()&&paused>0);
      $('#toast').dispatchEvent(new MouseEvent('mouseleave'));
      await new Promise(r=>setTimeout(r,150));
      check(out,'Undo resumes on leave',width()<paused);
      $('#tu').click();
      check(out,'Undo dismisses timer',$('#toast.hide'));
    } finally {
      if(old==null)delete root.dataset.graphics;else root.dataset.graphics=old;
      stopToast();
    }
  },

  async count(out) {
    const split=$('#scSplit').checked;
    scSetSplit(false);
    const saved = { db, scCounts, scSort, scShowMode, category: $('#scCategoryFilter').value,
      query: $('#scSearch').value, landscape: $('#scLandscape').checked, print: window.print };
    const sort = key => $(`[data-sc-sort=${key}]`).click();
    const order = () => [...$('#scBody').rows].map(row => row.dataset.id).join('');
    try {
      db = { ...db, items: [
        { id: 'a', name: 'Kit 10', category: 'A', catalog: 'R2' },
        { id: 'b', name: 'Kit 2', category: 'B', catalog: 'R1' },
        { id: 'c', name: 'Buffer', category: 'B', catalog: 'R10' },
      ], transactions: [{ type: 'in', itemId: 'a', qty: 10 }] };
      reindex();
      scCounts = { b: 0, a: 12 };
      scShowMode = 'all';
      $('#scCategoryFilter').value = $('#scSearch').value = '';
      go('stockcount');
      const layout=()=>JSON.stringify(['#scGuide','#scProgress','#scPrint','#scApply','#scSearch','.scCountInput','#scBody tr:nth-child(2)'].map(s=>$(s).getBoundingClientRect()));
      const family=document.documentElement.dataset.family;
      try {
        for(const {id} of FAMILIES){
          document.documentElement.dataset.family=id;
          scCounts={};renderStockCount();
          const blank=layout();
          scCounts={a:10};scRefreshRow('a');
          const match=layout();
          scCounts={a:12};scRefreshRow('a');
          check(out,id+' Count stays still for matches and differences',blank===match&&blank===layout());
        }
      } finally {
        document.documentElement.dataset.family=family;
        scCounts={b:0,a:12};renderStockCount();
      }
      const draft = JSON.stringify(scCounts);
      $('#scGuide').click();
      check(out, 'Count guide starts on search', $('#scTour').open && $('#scTipBack').disabled &&
        $('#scTipTitle').textContent === 'Find your items');
      $('#scTipNext').click();
      const spot = $('#scSpot').getBoundingClientRect(), cell = $('.scCountInput').getBoundingClientRect();
      check(out, 'Spotlight includes a visible quantity field', spot.left <= cell.left &&
        spot.right >= cell.right && spot.top <= cell.top && spot.bottom >= cell.bottom);
      $('#scTipBack').click();
      check(out, 'Guide can go back', $('#scTipBack').disabled);
      for (let i=0; i<5; i++) $('#scTipNext').click();
      check(out, 'Completing the tour preserves draft and filters', !$('#scTour').open &&
        JSON.stringify(scCounts) === draft && scShowMode === 'all' && order().length === 3);
      sort('category');
      if (scSort.dir < 0) sort('category');
      check(out, 'Category sorts by name within groups', order() === 'acb');
      sort('category');
      check(out, 'Category order reverses', order() === 'cba');
      sort('name');
      check(out, 'Item sort handles numeric names', order() === 'cba');
      sort('catalog');
      check(out, 'Catalog sort handles numeric codes', order() === 'bac');
      sort('system');
      check(out, 'System sort keeps counts with their items', order() === 'cba' &&
        $('.scCountInput[data-id=a]').value === '12' && $('.scCountInput[data-id=b]').value === '0');
      $('#scCategoryFilter').value = 'B';
      $('#scShow [data-show=todo]').click();
      sort('name');
      check(out, 'Count filters survive sorting', order() === 'c');
      $('#scPrint').click();
      check(out,'Preview has a margin and visible close control',
        $('#scPrintForm').offsetWidth<$('#scPrintModal').clientWidth*.96&&$('#scPrintClose').offsetWidth>0);
      $('#scPrintClose').click();
      check(out,'Closing the preview restores count focus and filters',
        !$('#scPrintModal.open')&&document.activeElement===$('#scPrint')&&order()==='c');
      $('#scPrint').click();
      check(out, 'Only the filtered rows appear in the preview', !$('#scPrintForm [name=scope]') &&
        $('#scPrintScope').textContent === 'B · Not counted · 1 item' &&
        $('#scProof tbody').rows.length === 1 && $('#scProof tbody td').textContent === 'Buffer');
      $('#scPrintForm [value=portrait]').click();
      const headers=()=>[...document.querySelectorAll('#scProof thead tr:last-child th')].map(th=>th.textContent).join(',');
      check(out,'Default sheet has four columns',headers()==='Item,Category,System,Counted');
      const compactHeight=$('#scProof tbody tr').offsetHeight;
      $('#sheetDensity [value=standard]').click();
      check(out,'Standard rows add writing space',$('#scProof tbody tr').offsetHeight>compactHeight);
      $('#sheetDensity [value=compact]').click();
      $('#sheetColumns [value="2"]').click();
      $('#sheetColumns [value="5"]').click();
      check(out,'Optional print columns match preview',headers()==='Item,Category,Catalog no.,System,Counted,Difference'&&$('#scSheet .sheetHeading').colSpan===6);
      $('#sheetColumns [value="2"]').click();
      $('#sheetColumns [value="5"]').click();
      check(out, 'Portrait preview is taller than wide', $('#scPaper').offsetHeight > $('#scPaper').offsetWidth);
      $('#scLandscape').click();
      check(out, 'Landscape preview is wider than tall', $('#scPaper').offsetWidth > $('#scPaper').offsetHeight);
      const width = $('#scPageSizer').offsetWidth;
      $('#scZoom').click();
      check(out, 'Preview zoom increases sheet size', $('#scPageSizer').offsetWidth > width &&
        $('#scPreview').scrollWidth > $('#scPreview').clientWidth);
      $('#scPrintCancel').click();
      check(out, 'Cancel clears preview and leaves filters alone', !$('#scProof') && order() === 'c');
      const printFiltered = () => {
        $('#scPrint').click();
        const preview = [...$('#scProof tbody').rows].map(row => row.textContent);
        if (preview.length === 2) check(out, 'Printed zero is distinct from blank', $('#scProof tbody').rows[1].querySelector('.sheetCount').textContent === '0');
        let names;
        window.print = () => {
          window.dispatchEvent(new Event('beforeprint'));
          check(out, 'Printed rows match the preview', document.body.classList.contains('print-sc') &&
            JSON.stringify(preview) === JSON.stringify([...$('#scSheet tbody').rows].map(row => row.textContent)));
          names = [...$('#scSheet tbody').rows].map(row => row.cells[0].textContent).join(',');
          window.dispatchEvent(new Event('afterprint'));
        };
        $('#scPrintForm button[type=submit]').click();
        return names;
      };
      check(out, 'Filtered printing honors Not counted', printFiltered() === 'Buffer');
      $('#scShow [data-show=all]').click();
      $('#scSearch').value = 'kit';
      $('#scSearch').dispatchEvent(new Event('input'));
      check(out, 'Search and category combine even when printing immediately', printFiltered() === 'Kit 2');
      $('#scCategoryFilter').value = '';
      sort('name');
      check(out, 'Filtered search follows descending item order', printFiltered() === 'Kit 10,Kit 2');
      $('#scShow [data-show=diff]').click();
      check(out, 'Differences excludes matching counts', printFiltered() === 'Kit 10');
      $('#scSearch').value = 'no matches';
      $('#scPrint').click();
      check(out, 'Empty results cannot print unfiltered items', !$('#scPrintModal.open') && !$('#scSheet tbody tr'));
      $('#scGuide').click();
      $('#scTipNext').click();
      check(out, 'Guide still works without matching rows', $('#scSpot').offsetWidth > 0);
      $('#scTipExit').click();
      $('#scResetFilters').click();
      check(out, 'Clear filters preserves sort and draft', order() === 'abc' && scCounts.b === 0 && scCounts.a === 12);
      db.items = Array.from({length:70}, (_,i) => ({id:String(i), name:'Item ' + i, category:'A'}));
      reindex();
      $('#scPrint').click();
      const first = $('#scProof tbody td').textContent;
      const scaledRows=scPages[0].length;
      check(out,'Print scale starts at 85%',Number($('#scProof').style.zoom)===0.85);
      $('#scaleLess').click();
      check(out,'Scale steps down by five',$('#sheetScale').textContent==='80%');
      for(let i=0;i<4;i++)$('#scaleMore').click();
      check(out,'Scaling changes pagination and print output',scPages[0].length<scaledRows&&Number($('#scSheet').style.zoom)===1);
      $('#sheetScale').click();
      check(out,'Scale resets to default',$('#sheetScale').textContent==='85%'&&scPages[0].length===scaledRows);
      $('#scNext').click();
      check(out, 'Multi-page preview advances', !$('#scPrev').disabled && $('#scProof tbody td').textContent !== first);
      $('#scPrev').click();
      check(out, 'Preview returns to the first page', $('#scPrev').disabled && $('#scProof tbody td').textContent === first);
      $('#scPrintCancel').click();
    } finally {
      $('#scTour').close();
      window.print = saved.print;
      scSetSplit(split);
      window.dispatchEvent(new Event('afterprint'));
      $('#scPrintModal').classList.remove('open');
      $('#scPrintForm [value=portrait]').checked = !saved.landscape;
      $('#scLandscape').checked = saved.landscape;
      ({ db, scCounts, scSort, scShowMode } = saved);
      reindex();
      $('#scSearch').value = saved.query;
      renderStockCount();
      $('#scCategoryFilter').value = saved.category;
      renderStockCount();
      go('dashboard');
    }
  },

  async category(out) {
    const saved = {db, st, prefs, scCounts, scShowMode, save: desk.save, query: $('#catalogSearch').value,
      category: $('#catalogCategory').value, scCategory: $('#scCategoryFilter').value, actFilter: {...actFilter}};
    try {
      st = {...st,owned:true};
      db = {items:[{id:'a',name:'Alpha',category:'Lab',color:'#112233'},
        {id:'b',name:'Beta',category:'Lab'}, {id:'c',name:'Gamma',category:'Store'}],
        settings:{preferences:{catFilter:'Lab'},countHistory:[{cats:['Lab']}]}, transactions:[],catalogLog:[]};
      prefs = {...prefs,catFilter:'Lab'};
      scCounts = {a:4, c:2};
      desk.save = async () => ({ok:false, error:'Test save failure'});
      render(); go('stockcount');
      $('#scCategoryFilter').value = 'Lab';
      $('#scApply').click();
      check(out, 'Review flags hidden counts', $('#scReviewSummary').textContent.includes('1 item hidden'));
      $('#scReviewForm').requestSubmit();
      await tick();
      check(out, 'Failed count save retains draft and stock', scCounts.a === 4 && !db.transactions.length &&
        db.settings.countHistory.length === 1 && $('#scReview.open'));
      $('#scReviewCancel').click();
      go('scanops');
      $('#catalogCategory').value = 'Lab';
      $('#catalogSearch').value = 'Alpha';
      $('#addItem').click();
      check(out, 'New items inherit the selected category and its color',
        $('#cCategory').value === 'Lab' && catalogColor === '#112233');
      $('#catClose').click();
      $('#rightViewTabs [data-right-view=catalogView]').click();
      check(out,'Catalog focuses its search field',document.activeElement===$('#catalogSearch'));
      $('#rightViewTabs [data-right-view=categoriesView]').click();
      await new Promise(resolve=>requestAnimationFrame(resolve));
      check(out,'Categories start collapsed with display options',!$('#categoryList details[open]')&&!!$('#categoryPager .displayButton'));
      $('#categorySearch').value='Alpha';
      $('#categorySearch').dispatchEvent(new Event('input'));
      check(out,'Item search shows matching items and full category size',document.querySelectorAll('#categoryList .categoryMember').length===1&&$('#categoryList summary').textContent.includes('1 of 2 items'));
      check(out,'Item label and remove icon target the matching item',$('#categoryList [data-edit="a"]').textContent==='Alpha'&&!!$('#categoryList [data-remove="a"]'));
      $('#categoryList .categoryMember .muted').click();
      check(out,'Clicking the category item balance edits that item',$('#cId').value==='a'&&$('#catModal').classList.contains('open'));
      $('#catClose').click();
      $('#categoryList [data-action=add]').click();
      check(out,'Category action preselects new item category',$('#cCategory').value==='Lab');
      $('#catClose').click();
      $('#newCategory').click();
      check(out,'New category starts with first item',$('#cCategory').value==='__new__'&&!$('#cCategoryNew').hidden);
      $('#catClose').click();
      $('#categorySearch').value='';
      const edit=()=>$('#categoryList [data-action=edit]').click();
      const outside=el=>el.dispatchEvent(new MouseEvent('mousedown',{bubbles:true,cancelable:true}));
      edit();
      check(out,'Category label opens editor without separate edit button',$('#categoryList [data-action=edit]').textContent==='Lab'&&!$('#categoryList .categoryTools [data-action=edit]'));
      outside($('#categoryBatchName'));
      check(out,'Inside click keeps category editor open',$('#categoryBatchModal.open'));
      outside($('#categoryBatchModal'));
      check(out,'Backdrop dismisses category editor',!$('#categoryBatchModal.open')&&!$('#confirmModal.open'));
      edit();
      $('#categoryPalette button').click();
      outside($('#categoryBatchModal'));
      check(out,'Changed colour prompts before discarding',$('#confirmModal.open')&&$('#categoryBatchModal.open'));
      outside($('#confirmModal'));
      check(out,'Dismiss only the top confirmation',!$('#confirmModal.open')&&$('#categoryBatchModal.open'));
      $('#categoryBatchCancel').click();
      $('#cfOk').click();
      edit();
      check(out, 'Edit preselects category and includes hidden items', $('#categoryBatchName').value === 'Lab' &&
        $('#categoryBatchScope').textContent.includes('2 items'));
      const rename = async name => {
        $('#categoryBatchName').value = name;
        $('#categoryBatchName').dispatchEvent(new Event('input'));
        await $('#categoryBatchForm').onsubmit({preventDefault() {},currentTarget:$('#categoryBatchForm')});
      };
      await rename('   ');
      check(out, 'Blank names blocked', !$('#categoryBatchName').validity.valid);
      await rename(' store ');
      check(out, 'Duplicate category blocked', !$('#categoryBatchName').validity.valid);
      await rename('New lab');
      check(out, 'Failed rename retains original data', db.items[0].category === 'Lab' && !db.catalogLog.length);
      desk.save = async () => ({ok:true});
      await rename(' New lab ');
      check(out, 'Rename updates all and only matching items', db.items.map(i=>i.category).join() === 'New lab,New lab,Store');
      check(out, 'Category rename preserves filters', prefs.catFilter === 'New lab' &&
        db.settings.preferences.catFilter === 'New lab' && $('#scCategoryFilter').value === 'New lab' &&
        $('#catalogCategory').value === 'New lab');
      check(out, 'Rename preserves counts, color and historical snapshots', scCounts.a === 4 &&
        db.items[0].color === '#112233' && db.settings.countHistory[0].cats[0] === 'Lab');
      const log = db.catalogLog.at(-1);
      db.items[1].category = 'Store';
      await window.restoreBulkEdit(log.id);
      check(out, 'Undo protects later changes to category membership', db.items[1].category === 'Store');
      db.items[1].category = 'New lab';
      await window.restoreBulkEdit(log.id);
      check(out, 'Undo restores original names and filter', db.items[1].category === 'Lab' && prefs.catFilter === 'Lab');
      edit();
      check(out,'Category batch editor stays in Categories',$('#categoryBatchModal.open')&&$('#categoriesView.active')&&!$('#bulkModal.open'));
      $('#categoryBatchName').value='Research';
      $('#categoryPalette button').click();
      await $('#categoryBatchForm').onsubmit({preventDefault(){},currentTarget:$('#categoryBatchForm')});
      check(out,'Category changes cover the whole group only',db.items.slice(0,2).every(i=>i.category==='Research'&&i.color===ITEM_COLORS[0])&&db.items[2].category==='Store');
      await window.restoreBulkEdit(db.catalogLog.at(-1).id);
      check(out,'Undo restores original category colours',db.items[0].color==='#112233'&&!db.items[1].color&&db.items[1].category==='Lab');
      st.owned = false;
      await renameCategory('Lab','Blocked');
      check(out, 'Read-only mode prevents rename', db.items[0].category === 'Lab');
    } finally {
      desk.save = saved.save;
      ({db,st,prefs,scCounts,scShowMode,actFilter} = saved);
      $('#categoryBatchModal').classList.remove('open');
      $('#rightViewTabs [data-right-view=catalogView]').click();
      $('#catalogSearch').value = saved.query;
      render();
      $('#catalogCategory').value = saved.category;
      renderStockCount();
      $('#scCategoryFilter').value = saved.scCategory;
      go('dashboard');
    }
  },

  async adjustments(out) {
    const saved = {db, st, scCounts, scUndoStack, scDraftTs, save:desk.save, draft:localStorage.getItem(SC_DRAFT_KEY)};
    try {
      st = {...st,owned:true};
      db = {items:[{id:'a',name:'Alpha'},{id:'b',name:'Beta'}],catalogLog:[],settings:{},
        transactions:[3,6].map((qty,i)=>({type:'in',itemId:'a',id:'entry'+i,lot:'L'+i,
          exp:'2031-04-01',date:'2025-01-01',qty}))};
      let writes=0;
      desk.save=async()=>{writes++;return {ok:true}};
      scCounts={a:4,b:2};
      reindex(); go('stockcount');
      $('#scApply').click();
      const form=$('#scReviewForm'), apply=form.querySelector('[type=submit]');
      check(out,'Unassigned shortage blocks save',apply.disabled && !writes);
      const fields=form.querySelectorAll('input[type=number]');
      const scan=(id,value)=>{
        const el=scReviewChanges.find(c=>c.id===id).section.querySelector('.scanField');
        el.value=value;
        return !el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
      };
      check(out,'Unknown lot leaves removal blank',scan('a','(10)OTHER')&&!fields[0].value&&!fields[1].value);
      check(out,'Scan allocates up to lot balance',scan('a','(17)310401(10)L0')&&fields[0].value==='3'&&apply.disabled);
      db.settings.scanning={profiles:{b:{source:'241',keys:[{field:'241',value:'SUP123'}],rules:[]}}};
      check(out,'Adjustment rejects a code taught to a different reagent',scan('a','(241)SUP123(10)L1')&&!fields[1].value);
      check(out,'Taught code fills surplus without submitting',scan('b','(241)SUP123(17)320520(10)NEW-12')&&
        form.elements.lot.value==='NEW-12'&&form.elements.expiry.value==='2032-05-20'&&!writes);
      scan('b','(10)OTHER');
      check(out,'Scan preserves existing details',form.elements.lot.value==='NEW-12');
      const set=(field,value)=>{field.value=value;field.dispatchEvent(new Event('input',{bubbles:true}))};
      set(fields[0],4);set(fields[1],1);
      check(out,'Cannot exceed the selected lot balance',apply.disabled);
      set(fields[0],2);set(fields[1],2);
      check(out,'Partial allocation blocks save',apply.disabled);
      form.querySelectorAll('[data-allocate]')[1].click();
      check(out,'Use lot fills only the remainder',fields[1].value==='3'&&!apply.disabled);
      set(form.elements.lot,'NEW-12');
      set(form.elements.expiry,'2032-05-20');
      set(form.elements.date,'2025-05-01');
      set(form.elements.by,'Sam');
      set(form.elements.remarks,'Shelf A');
      form.requestSubmit();
      await waitForWrite();
      const rows=db.transactions.slice(2), plus=rows.at(-1);
      check(out,'One write records exact entries and quantities',writes===1&&rows.length===3&&
        rows[0].entryId==='entry0'&&rows[0].qty===2&&rows[1].entryId==='entry1'&&rows[1].qty===3);
      check(out,'Surplus uses supplied receipt details',plus.lot==='NEW-12'&&plus.date==='2025-05-01'&&
        plus.exp==='2032-05-20'&&plus.by==='Sam'&&plus.remarks.includes('Shelf A'));
      check(out,'Balances, summary and draft reconcile',bal('a')===4&&bal('b')===2&&!scActive()&&
        db.settings.countHistory[0].removed===5&&db.settings.countHistory[0].added===2);
      check(out,'Count protects receipts, split removals and surplus',
        db.transactions.every(t=>undoReason(t,stockUndoIndex())===countLockReason));
      scCounts={b:0};
      renderStockCount();
      $('#scApply').click();
      check(out,'Single receipt prefilled for a zero count',form.querySelector('input[type=number]').value==='2'&&!apply.disabled);
      scCounts.b=1;
      form.requestSubmit();
      await tick();
      check(out,'Stale review keeps the changed draft and balances',writes===1&&scCounts.b===1&&bal('b')===2);
      scCounts={a:5,b:0};
      renderStockCount();
      $('#scApply').click();
      form.requestSubmit();
      await waitForWrite();
      const extra=db.transactions.at(-2);
      check(out,'Default surplus receipt and zero count save together',writes===2&&bal('b')===0&&bal('a')===5&&
        extra.lot==='ADJUSTMENT'&&extra.exp==='9999-12-31'&&extra.date===today());
      const receipt={type:'in',id:'after',itemId:'a',qty:1,ts:Date.now()};
      db.transactions.push(receipt,{...receipt,id:'other',itemId:'b'});
      reindex();
      scCounts={a:6};renderStockCount();
      $('#scApply').click();$('#cfOk').click();await waitForWrite();
      check(out,'Matching count protects just the counted item',writes===3&&
        undoReason(db.transactions.at(-2),stockUndoIndex())===countLockReason&&
        !undoReason(db.transactions.at(-1),stockUndoIndex()));
    } finally {
      closeScReview();
      desk.save=saved.save;
      ({db,st,scCounts,scUndoStack,scDraftTs}=saved);
      if(saved.draft===null)localStorage.removeItem(SC_DRAFT_KEY);else localStorage.setItem(SC_DRAFT_KEY,saved.draft);
      render();go('dashboard');
    }
  },

  async undoPolicy(out) {
    const saved={db,st,save:desk.save};
    try {
      st={...st,owned:true};
      let writes=0;
      desk.save=async()=>{writes++;return {ok:true}};
      const receipt={type:'in',itemId:'a',id:'in',qty:8,date:today(),ts:1,lot:'ABC'};
      const outRow={...receipt,type:'out',entryId:'in',qty:1,ts:2,id:'out'};
      db={items:[{id:'a',name:'A'},{id:'b',name:'B'}],settings:{},catalogLog:[],
        transactions:[receipt,outRow,{...outRow,id:'tie',date:'2020-01-01'},{...receipt,id:'b',itemId:'b',ts:3}]};
      render();
      check(out,'Tie resolved by entry order despite backdated withdrawal',
        histRowActions(outRow).includes('disabled')&&histRowActions(db.transactions[2]).includes('data-undo'));
      await window.doUndo('in');await window.doUndo('out');
      check(out,'Cannot cascade receipts or skip withdrawals',!writes&&bal('a')===6);
      await window.doUndo('tie');
      check(out,'Other items do not block undo',writes===1&&bal('a')===7&&bal('b')===8);
      window.undo('out');
      db.transactions.push({...outRow,id:'later',ts:4});
      $('#cfOk').click();await tick();
      check(out,'Stale confirmation checks again',writes===1&&!outRow.undone);
      desk.save=async()=>({ok:false,error:'test write failed'});
      await window.doUndo('later');
      check(out,'Failed undo preserves current history',!db.transactions.at(-1).undone);
      desk.save=async()=>({ok:true});
      await window.doUndo('later');await window.doUndo('out');await window.doUndo('in');
      check(out,'Undo proceeds one row at a time',bal('a')===0&&bal('b')===8);
      db.transactions.push({...receipt,id:'old',remarks:'Stock count adjustment',ts:5});
      migrateCountCheckpoints();
      db.transactions.at(-1).remarks='Recounted';
      await window.doUndo('old');
      check(out,'Legacy adjustments are protected',!db.transactions.at(-1).undone);
      window.editTx('old');
      check(out,'Legacy counted quantity is read only',$('#heQty').readOnly);
      $('#heClose').click();
      db.transactions.push({...receipt,id:'new',remarks:'Stock count adjustment',ts:6});
      migrateCountCheckpoints();
      check(out,'New remarks cannot create count locks',!undoReason(db.transactions.at(-1),stockUndoIndex()));
    } finally {
      desk.save=saved.save;
      ({db,st}=saved);
      render();
    }
  },

  async navigation(out) {
    const layout=stockLayout, saved=localStorage.getItem('invStockLayout');
    const find=()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'f',ctrlKey:true,cancelable:true}));
    try {
      for(const [tab,field] of [['dashboard','#dashSearch'],['stockcount','#scSearch'],['scanops','#catalogSearch'],['activity','#search']]){
        go(tab);
        if(tab==='scanops')$('#rightViewTabs [data-right-view=catalogView]').click();
        await tick(); find();
        check(out,'Ctrl+F focuses '+tab,document.activeElement===$(field));
        if(tab==='scanops'){
          const openCard=selector=>{
            const link=$(selector+' .histCardLink');
            if(!link)return;
            link.querySelector('svg').dispatchEvent(new MouseEvent('click',{bubbles:true}));
            check(out,selector+' opens the correct card without editing',
              $('#itemModal.open')&&sel===link.dataset.stockCard&&!$('.modalbg.open:is(#catModal,#histEditModal)'));
            closeItemModal();
          };
          openCard('#cat');
          const showHistory=$('#scanHistoryToggle').checked;
          showScanHistory(true);
          $('#rightViewTabs [data-right-view=historyView]').click();find();
          check(out,'Ctrl+F follows Scan history',document.activeElement===$('#scanRecentSearch'));
          openCard('#scanRecent');
          showScanHistory(showHistory);
          $('#rightViewTabs [data-right-view=catalogView]').click();
        }
      }
      const link=$('#hist .histCardLink');
      if(link){
        link.querySelector('svg').dispatchEvent(new MouseEvent('click',{bubbles:true}));
        check(out,'History opens stock card and leaves transaction editor closed',
          $('#itemModal.open')&&sel===link.dataset.stockCard&&!$('#histEditModal.open'));
        $('#stockLayout [data-layout=overview]').click();
        check(out,'Overview displays full balance',$('.stockRing strong').textContent===fmtNum(bal(sel)));
        closeItemModal();
        check(out,'Stock card returns to History',$('#activity.active'));
      }
      for(const [tab,id] of [['settings','settingsSearch'],['charts','chartSearch']]){
        go(tab);find();
        check(out,'Ctrl+F focuses '+tab,document.activeElement.id===id);
      }
    } finally {
      if($('#itemModal.open'))closeItemModal();
      stockLayout=layout;
      if(saved===null)localStorage.removeItem('invStockLayout');else localStorage.setItem('invStockLayout',saved);
      go('dashboard');
    }
  },

  async searchTools(out){
    const original={filter:actFilter,sort:actSort,page:mainHistPage,tab:$('#settingsTabs [aria-selected=true]'),query:$('#search').value};
    try{
      go('settings');
      const tabs=[...document.querySelectorAll('#settingsTabs [role=tab]')];
      for(const tab of tabs){
        tab.click();
        check(out,'Settings shows only '+tab.textContent,document.querySelectorAll('.settingsPage:not([hidden])').length===1
          &&!document.getElementById(tab.getAttribute('aria-controls')).hidden);
      }
      const field=$('#settingsSearch');
      field.value='backup';
      showLookup(field);
      check(out,'Settings results stay local',findMenu.querySelectorAll('h4').length===1&&findMenu.querySelector('h4').textContent.startsWith('Settings'));
      findMenu.querySelector('button').click();
      check(out,'Searching settings reveals the correct tab',!$('#settings-data').hidden);
      go('charts');
      check(out,'Chart name lookup finds expiry',lookupGroups('expiry',false,'charts').some(g=>g.label==='Charts'&&g.entries.length));
      $('#searchAllToggle').click();
      check(out,'Search all opens inside the title bar',document.activeElement===$('#titleSearch #everywhereSearch'));
      const groups=lookupGroups('backup',true,'charts');
      check(out,'Cross-tab search includes settings from Charts',groups.some(g=>g.label==='Settings'&&g.entries.length));
      actFilter={action:'',date:'all',category:'',by:'',item:''};
      actSort={key:'date',dir:-1};
      $('#search').value='';
      go('activity');await tick();
      check(out,'Switching views restores local search',titleFieldId()==='search'&&$('#searchAllToggle').getAttribute('aria-pressed')==='false');
      for(const id of ['fCategory','fItem','fBy']){
        const select=document.getElementById(id),option=select.options[1];
        document.getElementById(id+'Button').click();
        const input=findMenu.querySelector('input');
        check(out,id+' filter focuses a text field',document.activeElement===input);
        if(option){
          input.value=option.textContent;
          input.dispatchEvent(new Event('input'));
          const choice=[...findMenu.querySelectorAll('button')].find(b=>b.textContent===option.textContent);
          choice.click();
          check(out,id+' applies typed selection',select.value===option.value&&!findMenu);
          select.value='';select.dispatchEvent(new Event('change'));
        }else closeFindMenu();
      }
      $('#historyOrder').value='old';
      $('#historyOrder').dispatchEvent(new Event('change'));
      check(out,'History order selects oldest first',actSort.key==='date'&&actSort.dir===1&&$('#historyOrder').value==='old');
    }finally{
      closeFindMenu();
      actFilter=original.filter;actSort=original.sort;mainHistPage=original.page;
      $('#search').value=original.query;
      selectSettingsTab(original.tab);
      saveAct();go('dashboard');
    }
  },
  async portraits(out) {
    const saved={db,st,saveIcon:desk.saveIcon};
    try {
      st={...st,owned:true};
      db={...db,settings:{...db.settings,appIcon:'tabby'}};
      applyAppIcon();
      go('settings');
      const choices=[...document.querySelectorAll('#appIcons button')];
      await Promise.all(choices.map(b=>b.querySelector('img').decode()));
      check(out,'Eleven unique app portraits load including the Chinese dragon',
        new Set(choices.map(b=>b.querySelector('img').src)).size===11&&choices.some(b=>b.dataset.icon==='dragon'));
      let written;
      desk.saveIcon=async data=>{written=data.settings.appIcon;return {ok:true}};
      for(const b of [...choices,choices[0]]){
        written=null;
        b.click();await tick();
        check(out,'Saved '+b.title+' updates the icon and keeps the title text-only',
          written===b.dataset.icon&&b.getAttribute('aria-pressed')==='true'&&
          $('#appIconName').textContent===b.title&&
          $('link[rel=icon]').href.includes('/'+written+'.png')&&
          getComputedStyle($('#brandName'),'::before').content==='none');
      }
      desk.saveIcon=async()=>({ok:false,error:'Test save error'});
      choices[1].click();await tick();
      check(out,'Save failure keeps the previous icon',db.settings.appIcon==='tabby'&&choices[0].getAttribute('aria-pressed')==='true');
      go('scanops');
      const b=$('#addItem');
      check(out,'Categories follows Catalog',$('#rightViewTabs button').nextElementSibling.dataset.rightView==='categoriesView');
      check(out,'Catalog actions are compact',b.offsetWidth>0&&b.offsetWidth<115);
    } finally {
      desk.saveIcon=saved.saveIcon;
      ({db,st}=saved);
      applyAppIcon();go('dashboard');
    }
  },

  async lotCards(out) {
    const saved={db,stockLayout};
    try {
      const receipt={id:'receipt',itemId:'sample',type:'in',lot:'Lot 1',qty:10,by:'Robin',date:today(),exp:'9999-12-31'};
      db={...db,items:[{id:'sample',name:'Sample'}],transactions:[
        receipt,{...receipt,id:'withdrawal',entryId:'receipt',type:'out',qty:4,by:'Morgan'}
      ]};
      reindex();stockLayout='classic';openItem('sample');
      const meta=$('#entryList .lotMeta');
      check(out,'Collapsed entry includes date and user',meta.textContent.includes(fmt(today()))&&meta.textContent.includes('Robin'));
      check(out,'Stock heading omits expiry and shipment task',!$('#mExpMeta')&&!$('#mSub').textContent.includes('No verification'));
      check(out,'No expiry is not shown as year 9999',$('.lotIdentity + .lotExpiry').textContent.includes('No expiry'));
      check(out,'Classic shows divided remaining fraction',$('.lotTrack i').style.width==='60%'&&getComputedStyle($('.lotTrack')).maskImage!=='none');
      check(out,'Receipt date copies the displayed value',meta.querySelector('[data-copy]').dataset.copy===fmt(today())&&!$('.lotExpiry [data-copy]'));
      check(out,'Lot copy icon is visible on collapsed header',$('.lotIdentity [data-copy]').dataset.copy==='Lot 1'&&!$('.entry .details [data-copy]'));
      $('.stockLotToggle').click();
      check(out,'Login stays in the lot header only',!!$('.entry.open .lotMeta .lotMovement.in')&&!$('.entry.open .details .lotMovement.in'));
      check(out,'Expanded movements show signed incoming and outgoing quantities',
        $('.entry.open .lotMovement.in strong').textContent==='+10'&&$('.lotMovement.out strong').textContent==='−4');
      stockLayout='overview';renderItem();
      check(out,'Overview retains the open receipt, segmented bar and summary',
        $('.entry.open .lotTrack i').style.width==='60%'&&getComputedStyle($('.lotTrack')).maskImage!=='none'&&$('.stockRing strong').textContent==='6');
      receipt.qty=25;receipt.exp='2099-04-01';reindex();stockLayout='classic';renderItem();
      check(out,'Large receipts divide by actual units',getComputedStyle($('.lotTrack')).getPropertyValue('--step').trim()==='4%');
      check(out,'Expiry copies displayed date',$('.lotExpiry [data-copy]').dataset.copy===fmt(receipt.exp));
      check(out,'No arrival tags for one shipment',!$('#entryList .arrivalTag'));
      db.transactions.push({...receipt,id:'second',lot:'Lot 2',date:'2001-01-01',exp:'2099-10-01'});reindex();renderItem();
      check(out,'Receipt date determines first and last arrivals',
        !!$('#entryList > .arrivalTag.first + [data-entry-id=second]')&&!!$('#entryList > [data-entry-id=receipt] + .arrivalTag.last'));
      const sameDay=[{date:today(),ts:10},{date:today(),ts:5}];
      check(out,'Same day uses recorded time',shipmentOrder(sameDay).get(sameDay[0])==='last');
      check(out,'No guessed order for tied receipts',shipmentOrder([{date:today()},{date:today()}]).size===0);
      const toggle=$('#shipmentToggle');
      check(out,'Mixed shipments offer expand all',toggle.textContent.trim()==='Expand all');
      toggle.click();
      check(out,'Expand all opens both shipments',$$('#entryList .entry.open .stockLotToggle[aria-expanded=true]').length===2);
      stockLayout='overview';renderItem();
      check(out,'Overview retains collapse all',toggle.textContent.trim()==='Collapse all');
      check(out,'Overview expiry sorting preserves arrival labels',!!$('#entryList > [data-entry-id=receipt]:first-child + .arrivalTag.last'));
      toggle.click();
      check(out,'Collapse all closes both shipments',!$('#entryList .entry.open')&&toggle.getAttribute('aria-expanded')==='false');
      $('#stockCatalog').click();
      await tick();
      check(out,'Stock shortcut reveals the exact catalog row',$('#catalogView.active')&&$('#cat .foundRow')?.dataset.editCat==='sample'&&!$('#itemModal.open'));
    } finally {
      closeItemModal();({db,stockLayout}=saved);render();
    }
  },

  async nameChange(out) {
    const saved={db,st,saveName:desk.saveName,hint:$('#appNameHint').textContent};
    try {
      st={...st,owned:true};
      let requested;
      desk.saveName=async data=>{requested=data.settings.appName;return {ok:false,error:'File exists'}};
      $('#appName').value=' Lab A.EXE ';
      await $('#saveAppName').onclick();
      check(out,'Failed rename preserves saved inventory name',requested==='Lab A'&&db===saved.db);
      desk.saveName=async data=>({ok:true,renamed:data.settings.appName+'.exe'});
      await $('#saveAppName').onclick();
      check(out,'Successful rename updates brand and shows reopen hint',db.settings.appName==='Lab A'&&
        $('#brandName').textContent==='Lab A'&&$('#appNameHint').textContent.includes('Lab A.exe'));
    } finally {
      desk.saveName=saved.saveName;
      ({db,st}=saved);
      $('#appNameHint').textContent=saved.hint;
      applyAppName();
    }
  },

  async categoryScanning(out) {
    const saved={db,st,accessState,save:desk.save};
    const change=(selector,value)=>{
      const el=$(selector);
      el.value=value;
      for(const type of ['input','change'])el.dispatchEvent(new Event(type,{bubbles:true}));
    };
    let writes=0;
    try{
      st={...st,owned:true};accessState={admin:false,locked:[]};
      const items=['Lab A','Lab A','Lab B','Other'].map((category,n)=>({category,id:'item'+n,catalog:'R'+n,name:'Kit '+n}));
      const rule={when:'starts',value:'OLD',field:'241',op:'keep',arg:'',count:''};
      const key={field:'01',value:'12345678901234'};
      const prior={source:'240',keys:[key],rules:[rule]};
      db={items,transactions:[],catalogLog:[],settings:{scanning:{profiles:{item0:prior}}}};
      desk.save=async()=>{writes++;return {ok:true}};
      reindex();go('settings');$('#settingsTab-scanning').click();
      const open=$('#bcBatchOpen'),apply=$('#bcBatchApply');
      open.click();
      check(out,'Batch opens with no selected categories or pending changes',!!$('#bcBatchModal.open')&&apply.disabled&&!$('#bcBatchCategories input:checked'));
      change('#bcBatchSearch','Lab');
      $('#bcBatchAll').click();
      change('#bcBatchSource','01');
      check(out,'Category selection previews only matching reagents',$$('#bcBatchPreview>div').length===3&&!$('#bcBatchPreview').textContent.includes('Kit 3')&&!writes);
      apply.click();await tick();
      const profiles=db.settings.scanning.profiles;
      check(out,'One save updates both categories and preserves taught codes and rules',
        writes===1&&profiles.item0.source==='01'&&profiles.item0.keys[0].value===key.value&&profiles.item0.rules[0].value==='OLD'&&
        profiles.item1.source==='01'&&profiles.item2.source==='01'&&!profiles.item3&&db.items===items&&prior.source==='240');
      open.click();
      $('#bcBatchCategories input').click();
      change('#bcBatchMode','add');
      check(out,'Incomplete batch rules cannot be saved',apply.disabled);
      change('#bcBatchRules [data-key=value]','NEW');
      apply.click();await tick();
      check(out,'Custom rules precede old rules only in selected category',writes===2&&db.settings.scanning.profiles.item0.rules.length===2&&
        !db.settings.scanning.profiles.item2.rules.length&&Barcode.resolve('(01)12345678901234(240)R0(10)NEW123').ref==='R0');
      open.click();$('#bcBatchCategories input').click();change('#bcBatchMode','clear');
      apply.click();
      check(out,'Removing custom rules requests confirmation',!!$('#confirmModal.open')&&writes===2);
      $('#cfCancel').click();
      const before=db;
      desk.save=async()=>({ok:false,error:'Test failed write'});
      apply.click();$('#cfOk').click();await tick();
      check(out,'Failed batch leaves active rules and editor intact',db===before&&!!$('#bcBatchModal.open')&&!apply.disabled);
      desk.save=async()=>({ok:true});
      apply.click();$('#cfOk').click();await tick();
      check(out,'Removing custom rules keeps learned codes and source',
        !db.settings.scanning.profiles.item0.rules.length&&db.settings.scanning.profiles.item0.keys[0].value===key.value&&db.settings.scanning.profiles.item0.source==='01');
      accessState.locked=['scanning'];Barcode.updateAccess();
      check(out,'Scanning lock also protects batch changes',open.disabled);
      st.owned=false;accessState.locked=[];Barcode.updateAccess();
      check(out,'Read-only users cannot batch edit scan rules',open.disabled);
    }finally{
      $('#cfCancel').click();$('#bcBatchCancel').click();
      ({db,st,accessState}=saved);desk.save=saved.save;
      reindex();Barcode.refresh();go('dashboard');render();
    }
  },

  async barcodeRules(out) {
  const saved={db,st,save:desk.save,batchQueue,accessState,bulkSelectedItemId,bulkLastParsed};
    const scan=(field,raw)=>{
      const el=$(field);
      el.value=raw;
      el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
    };
    const change=(selector,value)=>{
      const el=$(selector);
      el.value=value;
      for(const type of ['input','change'])el.dispatchEvent(new Event(type,{bubbles:true}));
    };
    try{
      st={...st,owned:true};
      accessState={admin:false,locked:[]};
      const gtin='12345678901234',sample=`(01)${gtin}(240)R100(10)AA12(17)311231`;
      const a={id:'a',name:'Alpha',catalog:'R100',category:'Test'},b={id:'b',name:'Beta',catalog:'Q450',category:'Test'};
      db={items:[a,b],transactions:[],settings:{},catalogLog:[]};
      batchQueue=[];reindex();
      const resolve=(raw,cfg={})=>Barcode.resolve(raw,{mode:'auto',enabled:true,preferred:'240',fallback:'01',warn:true,profiles:{},...cfg});
      const withRules=(raw,rules)=>resolve(raw,{profiles:{a:{source:'01',keys:[],rules}}});
      check(out,'All original GTIN mappings remain available',Object.entries(PRODUCT_CATALOG_ALIASES).every(([id,code])=>
        resolve(`(01)${id}(10)TEST`).ref===code));
      check(out,'Preserve DDK lot correction',resolve('(01)08800037002808(10)DDK82').p.lot==='11DDK82');
      check(out,'Keep original linear label dates and references',resolve('DP 3410-1601-3 E E260309CB08032027').p.exp==='2027-03-08'&&
        resolve('DP 3410-1601-3 E E260309CB08032027').ref==='DP 3410-1601-3 E');
      const raw=`]C101${gtin}241Q450\x1d10AV15\x1d17311231`;
      check(out,'Raw GS1 customer reference survives other identifiers',resolve(raw).hit?.id==='b'&&resolve(raw).p.lot==='AV15');
      check(out,'Exact reference overrides global preference',resolve(sample,{preferred:'01',fallback:'240'}).hit===a);
      const fresh=`(01)${gtin}(240)ZX123`;
      check(out,'Preferred field and fallback apply to unknown labels',resolve(fresh).ref==='ZX123'&&
        resolve(fresh,{preferred:'01',fallback:'240'}).ref===gtin&&resolve(`(01)${gtin}`).ref===gtin);
      const select={when:'starts',value:'AA',field:'240',op:'keep'};
      check(out,'Lot rule precedes other conditions and default identifier',withRules(sample,[{when:'always',field:'01',op:'keep'},select]).ref==='R100'&&
        withRules(sample.replace('AA','ZZ'),[select]).ref===gtin);
      check(out,'Remove prefix on matching lot only',withRules('(240)XXR100(10)AA123',[{...select,op:'strip',arg:'XX'}]).hit===a&&
        !withRules('(240)XXR100(10)BB123',[{...select,op:'strip',arg:'XX'}]).hit);
      const slice={field:'raw',op:'slice',arg:'3',count:'4'};
      check(out,'Format and length conditions extract a range',
        withRules('XXR100FF',[{...slice,when:'mask',value:'XXR###??'}]).hit===a&&
        withRules('XXR100FF',[{...slice,when:'length',value:'8'}]).hit===a);
      check(out,'Absent field can trigger a rule',withRules('(241)XXR100',[{when:'missing',value:'240',field:'241',op:'strip',arg:'XX'}]).hit===a);
      const map={field:'01',op:'fixed',when:'gtin',value:gtin,arg:'R100'};
      check(out,'GTIN can map to catalog without claiming unrelated codes',
        withRules(`(01)${gtin}`,[map]).hit===a&&!withRules('(01)11111111111111',[map]).hit);
      let written;
      desk.save=async data=>{written=structuredClone(data);return {ok:true}};
      go('settings');$('#settingsTab-scanning').click();
      scan('#bcTest',sample);
      check(out,'Scanning test identifies a reagent without saving',!written&&$('#bcOutput').textContent.includes('Alpha'));
      change('#bcPreferred','01');
      $('#bcSave').click();await tick();
      check(out,'Shared preference stored and fallback kept distinct',written?.settings.scanning.preferred==='01'&&written.settings.scanning.fallback!=='01');
      editCat('a');scan('#catScan',sample);
      $('#bcSample [value="01"]').click();$('#bcSample [data-teach]').click();
      $('#bcAdd').click();change('#bcRules [data-key=value]','AA');
      check(out,'Teaching changes only the item draft',$('#cCatalog').value==='R100'&&!db.settings.scanning.profiles.a);
      $('#catForm').requestSubmit();await tick();
      const only=`(01)${gtin}(10)AA12(17)311231`;
      check(out,'Teaching persists by item id, separate from catalog',written?.settings.scanning.profiles.a?.keys[0]?.value===gtin&&
        item('a').catalog==='R100'&&Barcode.resolve(only).hit?.id==='a'&&Barcode.resolve(sample).ref==='R100');
      check(out,'Turning off profiles bypasses taught codes',!Barcode.resolve(only,{...db.settings.scanning,enabled:false}).hit);
      check(out,'Plain taught GTIN works without a lot',Barcode.resolve(gtin).hit?.id==='a');
      accessState.locked=['scanning'];Barcode.updateAccess();
      check(out,'Standard users can test locked rules but cannot change them',
        $('#bcConfig').inert&&$('#bcDefaults').inert&&!$('#bcTest').closest('[inert]'));
      accessState.locked=[];Barcode.updateAccess();
      editCat('a');
      check(out,'Rules reopen for editing',$('#bcRules [data-key=value]')?.value==='AA'&&$('#bcSource').value==='01');
      $('#catClose').click();
      const conflict=sample.replace('R100','Q450');
      batchAddScan(conflict);
      check(out,'Conflicting identifiers never auto-queue a transaction',!batchQueue.length&&$('#confirmModal.open')&&$('#cfOk').disabled);
      $('#cfCancel').click();
      check(out,'Cancel keeps the batch unchanged',!batchQueue.length);
      batchAddScan(conflict);
      $('#cfExtra input[name=scanMatch]').click();$('#cfOk').click();
      check(out,'Explicit choice queues just the chosen item',batchQueue.length===1&&batchQueue[0].itemId==='a');
      scan('#bulkScan',only);
      check(out,'Single scan resolves taught key and lot',bulkSelectedItemId==='a'&&$('#bulkLot').value==='AA12');
      go('dashboard');scan('#dashSearch',only);
      check(out,'Dashboard can open the taught stock card',sel==='a'&&$('#itemModal.open'));
      scan('#scanIn',only);
      check(out,'Stock card uses the same taught key',$('#inLot').value==='AA12');
      scan('#scanIn','(240)Q450(10)OTHER(17)311231');
      check(out,'Wrong product cannot overwrite the lot',$('#inLot').value==='AA12');
      closeItemModal();
      go('stockcount');scan('#scSearch',only);
      check(out,'Count jumps to the taught item',document.activeElement.closest('tr')?.dataset.id==='a');
      editCat('a');
      $('#bcEditor').open=true;
      $('#bcKeys [data-forget]').click();
      desk.save=async()=>({ok:false,error:'Test failed write'});
      $('#catForm').requestSubmit();await tick();
      check(out,'Failed write preserves taught code and editor',Barcode.resolve(only).hit?.id==='a'&&$('#catModal.open'));
    }finally{
      $('#cfCancel').click();$('#catModal').classList.remove('open');closeItemModal();
      $('#clearBulkScan').click();$('#bcTest').value='';$('#bcFilter').value='';
      ({db,st,batchQueue,accessState,bulkSelectedItemId,bulkLastParsed}=saved);desk.save=saved.save;
      Barcode.refresh();reindex();renderBatchQueue();go('dashboard');render();
    }
  },

  async batchLots(out) {
    const saved = {db, st, batchQueue, save:desk.save, by:$('#batchBy').value, scan:$('#batchScan').value};
    try {
      st = {...st,owned:true};
      db = {...db,items:[{id:'kit',name:'Kit',catalog:'K100'}],catalogLog:[],
        transactions:['A','B'].map((lot,index)=>({id:'stock'+lot,itemId:'kit',type:'in',lot,qty:4,
          exp:index?'2031-01-01':'2030-01-01'}))};
      reindex();
      batchQueue = [];
      const scan = lot => batchAddScan('(240)K100(10)' + lot);
      scan('B'); scan('A'); scan('B');
      check(out, 'Different lots of one item stay separate and match the right entries',
        batchQueue.length === 2 && batchQueue[0].entryId === 'stockB' && batchQueue[0].qty === 2 &&
        batchQueue[1].entryId === 'stockA' && batchQueue[1].qty === 1);
      $('#batchScan').value = '240K100\x1d';
      $('#batchScan').dispatchEvent(new Event('input'));
      $('#batchScan').value += '10C\x1d17320101';
      $('#batchScan').dispatchEvent(new Event('input'));
      $('#batchScan').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'}));
      check(out, 'GS separator before a new lot does not submit early', batchQueue.length === 3 &&
        batchQueue[2].dir === 'in' && batchQueue[2].lot === 'C' && batchQueue[2].exp === '2032-01-01');
      const last = () => $('#batchQueue .batchRow:last-child');
      last().querySelector('[data-dir=out]').click();
      check(out, 'Unknown lot cannot silently log out another lot', !batchQueue[2].entryId && batchIssues().length);
      const select = last().querySelector('select');
      select.value = 'stockB';
      select.dispatchEvent(new Event('change'));
      batchQueue[2].qty = 3;
      check(out, 'Combined withdrawals cannot overdraw the same entry', batchIssues().length === 1);
      last().querySelector('[data-dir=in]').click();
      check(out, 'Switching back restores scanned lot and expiry', batchQueue[2].lot === 'C' &&
        batchQueue[2].exp === '2032-01-01');
      desk.save = async () => ({ok:true});
      $('#batchConfirm').click();
      const confirm = _cfCb;
      $('#cfCancel').click();
      await confirm();
      check(out, 'Mixed batch saves each lot separately', db.transactions.slice(2).map(t=>t.lot).join() === 'B,A,C' &&
        entries('kit').find(e=>e.lot==='B').left === 2 && entries('kit').find(e=>e.lot==='A').left === 3 &&
        entries('kit').find(e=>e.lot==='C').left === 3);
      batchAddScan('K100');
      check(out, 'Plain catalog lookup retains default stock selection', batchQueue[0].entryId === 'stockA');
    } finally {
      desk.save = saved.save;
      ({db,st,batchQueue} = saved);
      $('#batchBy').value = saved.by;
      $('#batchScan').value = saved.scan;
      render(); renderBatchQueue();
    }
  },

  async batchSave(out) {
    const saved = { db, st, batchQueue, by: $('#batchBy').value, save: desk.save };
    try {
      st = {...st,owned:true};
      db = {...db,items:[{id:'in',name:'Alpha'},{id:'out',name:'Beta'}],catalogLog:[],
        transactions:[{id:'entry',itemId:'out',type:'in',lot:'B',exp:'2030-01-01',qty:4}]};
      reindex();
      batchQueue = [
        {key:'1',itemId:'in',dir:'in',lot:'A',exp:'2030-02-01',qty:3},
        {key:'2',itemId:'out',dir:'out',entryId:'entry',lot:'B',exp:'2030-01-01',qty:2},
      ];
      renderBatchQueue();
      const submit = async ok => {
        desk.save = async () => ({ok, error:'Test batch save failure'});
        $('#batchConfirm').click();
        const confirm = _cfCb;
        $('#cfCancel').click();
        await confirm();
      };
      await submit(false);
      check(out, 'Failed batch retains queue and stock', batchQueue.length === 2 && db.transactions.length === 1);
      await submit(true);
      check(out, 'Retry applies both movements once', !batchQueue.length && db.transactions.length === 3 &&
        bal('in') === 3 && bal('out') === 2 && db.transactions[2].entryId === 'entry');
    } finally {
      desk.save = saved.save;
      ({db,st,batchQueue} = saved);
      $('#batchBy').value = saved.by;
      render(); renderBatchQueue();
    }
  },

  async dashboardPrint(out){
    const saved={db,view:prefs.catView,filter:prefs.catFilter,query:$('#dashSearch').value,print:window.print};
    try{
      const items=['Alpha','Beta','Gamma'].map((name,i)=>({name,id:name,category:i===2?'Kits':'Tests',color:'#12b899'}));
      const transactions=[['Alpha',2],['Alpha',3],['Beta',10],['Gamma',2]].map(([itemId,qty],i)=>({
        type:'in',id:'test'+i,itemId,qty,lot:'L'+i,date:today(),exp:'2099-01-01'}));
      db={...db,items,transactions};reindex();
      prefs.catFilter='';prefs.catView='bars';$('#dashSearch').value='';go('dashboard');renderItems();
      const parts=$$('#items [data-stock-row="Alpha"] .seg');
      check(out,'One bar panel per category',$$('#items .barPanel').length===2);
      check(out,'Receipts have separate shades and proportional widths',parts.length===2&&parts[0].style.background!==parts[1].style.background&&parts.reduce((sum,el)=>sum+parseFloat(el.style.width),0)===50);
      check(out,'Independent category maximum',$('#items [data-stock-row="Gamma"] .seg').style.width==='100%');
      $('#dashSearch').value='Alpha';renderItems();$('#printBtn').click();
      check(out,'Dashboard preview uses search and balance',$('#scProof tbody').rows.length===1&&$('#scProof tbody td').textContent==='Alpha'&&$('#scProof thead').textContent.includes('Balance'));
      const col=$('#dashColumns [value="4"]');col.click();
      check(out,'Dashboard preview columns respond',$('#scProof thead').textContent.includes('Usable'));
      col.click();
      let printed=false;
      window.print=()=>{
        window.dispatchEvent(new Event('beforeprint'));
        printed=$('#scSheet tbody').rows.length===1&&$('#scSheet tbody td').textContent==='Alpha'&&document.body.classList.contains('print-sc');
        window.dispatchEvent(new Event('afterprint'));
      };
      $('#scPrintForm button[type=submit]').click();
      check(out,'Dashboard print keeps bars view and filter',printed&&prefs.catView==='bars'&&$('#dashSearch').value==='Alpha');
      const scope=prefs.dataScope;
      try{
        prefs.dataScope='6m';
        db.items.push({id:'new',name:'New',category:'Tests'},{id:'old',name:'Old',category:'Tests'});
        db.transactions.push({id:'r',type:'in',qty:1,itemId:'old',date:'2001-01-01'},
          {id:'w',type:'out',qty:1,itemId:'old',entryId:'r',date:'2001-01-02'});
        reindex();
        check(out,'Category includes new and depleted items outside date range',
          ['card','table','bars','trends'].every(layout=>itemsView('Tests','',layout).filter(i=>!bal(i.id)).length===2));
      }finally{prefs.dataScope=scope}
    }finally{
      if($('#scPrintModal.open'))closeScPrint();
      window.print=saved.print;db=saved.db;reindex();prefs.catView=saved.view;prefs.catFilter=saved.filter;$('#dashSearch').value=saved.query;render();
    }
  },
  async toolbar(out) {
    const pendingSave = prefSaveTimer;
    renderDensity();
    check(out,'Applying startup table density does not schedule a preference save',
      $('#activity').classList.contains('compactTable') && prefSaveTimer === pendingSave);
    if (typeof go === 'function') go('dashboard');
    const bar = $('.viewBar');
    check(out, '.dashSearchRow removed', !$('.dashSearchRow'));
    check(out,'Dashboard search in title bar',!!$('#main .top #dashSearch'));
    for (const id of ['#batchDeleteBtn', '#sortBtn', '#colBtn', '#moreBtn'])
      check(out, `${id} inside .viewBar`, bar && $(id) && bar.contains($(id)));
    for (const id of ['#printBtn','#dashReset','#expandAll'])
      check(out, `${id} visible icon in toolbar`, $(id).closest('.dashTools')&&$(id).offsetWidth&&!$(id).textContent.trim()&&$(id).getAttribute('aria-label'));
    check(out, '#qlMode not in toolbar', !(bar && bar.querySelector('#qlMode')));
    const more = $('#moreBtn'), menu = $('#moreMenu');
    if (more && menu) {
      more.click(); await tick();
      check(out, '#moreBtn opens #moreMenu', menu.classList.contains('open'));
      check(out, '#moreBtn aria-expanded=true when open', more.getAttribute('aria-expanded') === 'true');
      document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      await tick();
      check(out, 'outside mousedown closes #moreMenu', !menu.classList.contains('open'));
      more.click(); await tick();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await tick();
      check(out, 'Escape closes #moreMenu', !menu.classList.contains('open'));
    }
    const prev = prefs.catView;
    prefs.catView = 'card'; renderItems(); await tick();
    check(out, 'Batch delete hidden in card view', $('#batchDeleteBtn').classList.contains('hide'));
    prefs.catView = 'table'; renderItems(); await tick();
    check(out, 'Batch delete shown in table view', !$('#batchDeleteBtn').classList.contains('hide'));
    if (more && menu && typeof setUiScaleFactor === 'function') {
      const prevScale = getUiScaleFactor();
      for (const scale of [1, 1.4]) {
        await setUiScaleFactor(scale);
        for (const v of ['card', 'table', 'trends','bars']) {
          prefs.catView = v; renderItems(); await tick();
          more.click(); await tick();
          const m = menu.getBoundingClientRect();
          check(out, `More menu inside viewport at ${scale * 100}% ${v} view`,
            m.width > 0 && m.left >= 0 && m.right <= innerWidth + 1, [m.left, m.right].map(Math.round));
          closeTransientPopups();
        }
      }
      await setUiScaleFactor(prevScale);
    }
    prefs.catView = prev; renderItems();
    if ($('#expandAll')) {
      if (more && menu) { more.click(); await tick(); }
      $('#expandAll').click(); await tick();
      check(out, '#expandAll opens All items', $('#allModal').classList.contains('open'));
      $('#allViewToggle [data-layout=table]').click();
      check(out,'All items opens table in place',$('#allBody table')&&prefs.catView===prev);
      $('#allViewToggle [data-layout=card]').click();
      check(out,'All items switches back to cards',$('#allBody.grid')&&prefs.catView===prev);
      $('#allViewToggle [data-layout=trends]').click();
      check(out,'All items offers independent Trends view',$('#allBody.trends')&&prefs.catView===prev);
      $('#allBody [data-months="3"]').click();
      check(out,'All items can change the chart period',$('#allBody [data-months="3"]').getAttribute('aria-pressed')==='true');
      check(out, 'More menu closed after Open all items', !(menu && menu.classList.contains('open')));
      $('#allClose').click(); await tick();
    }
  },

  async qlorder(out) {
    const ql = $('#qlMode');
    check(out, '#qlMode inside Settings workspace card', ql && $('#settings .workspaceCard')?.contains(ql));
    if (!ql) return;
    const prev = db.settings.quickLogoutMode || 'fefo';
    ql.querySelector('[data-mode=fifo]').click(); await tick();
    check(out, 'FIFO click sets quickLogoutMode=fifo', db.settings.quickLogoutMode === 'fifo');
    check(out, 'FIFO button active', ql.querySelector('[data-mode=fifo]').classList.contains('active'));
    ql.querySelector('[data-mode=fefo]').click(); await tick();
    check(out, 'FEFO click sets quickLogoutMode=fefo', db.settings.quickLogoutMode === 'fefo');
    if (prev !== 'fefo') ql.querySelector(`[data-mode=${prev}]`).click();
    // Data replaced while Settings is open (Restore, or another computer's save).
    go('settings'); await tick();
    const was = db.settings.quickLogoutMode || 'fefo', other = was === 'fifo' ? 'fefo' : 'fifo';
    db.settings.quickLogoutMode = other; render(); await tick();
    check(out, 'Settings toggle follows data reload', ql.querySelector(`[data-mode=${other}]`).classList.contains('active'));
    db.settings.quickLogoutMode = was; render(); go('dashboard');
  },

  async effects(out) {
    const html = document.documentElement;
    const saved = { g: localStorage.getItem('invGraphics'), m: localStorage.getItem('invMotionOverride') };
    check(out, '#motionToggle removed', !$('#motionToggle'));
    check(out, '#graphicsMode removed', !$('#graphicsMode'));
    check(out, '#effectsMode exists', $('#effectsMode'));
    check(out, 'setEffectsLevel defined', typeof setEffectsLevel === 'function');
    check(out, 'effectsLevel defined', typeof effectsLevel === 'function');
    if (typeof setEffectsLevel === 'function' && $('#effectsMode')) {
      const expect = { low: ['low', 'auto', 'low', '0'], standard: ['high', 'auto', 'high', '0'], full: ['high', 'on', 'high', '1'] };
      for (const [lvl, [g, m, sg, sm]] of Object.entries(expect)) {
        setEffectsLevel(lvl); await tick();
        check(out, `${lvl}: data-graphics=${g}`, html.dataset.graphics === g, html.dataset.graphics);
        check(out, `${lvl}: data-motion=${m}`, html.dataset.motion === m, html.dataset.motion);
        check(out, `${lvl}: stored invGraphics=${sg}`, localStorage.getItem('invGraphics') === sg);
        check(out, `${lvl}: stored invMotionOverride=${sm}`, localStorage.getItem('invMotionOverride') === sm);
        const b = $(`#effectsMode [data-effects=${lvl}]`);
        check(out, `${lvl}: button active + aria-pressed`, b && b.classList.contains('active') && b.getAttribute('aria-pressed') === 'true');
        check(out, `${lvl}: effectsLevel() round-trips`, effectsLevel() === lvl);
      }
      localStorage.setItem('invGraphics', 'low'); localStorage.setItem('invMotionOverride', '1');
      check(out, 'mixed low+override reads as low', effectsLevel() === 'low');
      $('#effectsMode [data-effects=standard]').click(); await tick();
      check(out, 'clicking Standard applies it', effectsLevel() === 'standard' && html.dataset.graphics === 'high');
    }
    const row = $('#genshinBlurRow');
    if (row) {
      const fam = html.dataset.family;
      html.dataset.family = 'glass';
      check(out, 'blur row hidden off Genshin', getComputedStyle(row).display === 'none');
      html.dataset.family = 'genshin';
      check(out, 'blur row shown on Genshin', getComputedStyle(row).display !== 'none');
      html.dataset.family = fam;
      check(out, 'blur help text says Effects', /Effects is set to Low/.test(row.querySelector('.helpDot')?.dataset.help || ''));
    }
    saved.g === null ? localStorage.removeItem('invGraphics') : localStorage.setItem('invGraphics', saved.g);
    saved.m === null ? localStorage.removeItem('invMotionOverride') : localStorage.setItem('invMotionOverride', saved.m);
    if (typeof applyGraphics === 'function') { applyGraphics(); applyMotion(); }
  },

  async redraws(out) {
    const saved={db,st,prefs,dirtyBackup,stockSelId,save:desk.save,view:$('.view.active').id,query:$('#dashSearch').value};
    const writes=[];
    try {
      st={...st,owned:true};
      db={...db,settings:{...db.settings},catalogLog:[],transactions:[],items:[
        {id:'a',name:'Alpha',category:'A',reorder:1},
        {id:'b',name:'Beta',category:'B',reorder:1}
      ]};
      prefs={...PREFD};
      desk.save=async data=>{writes.push(data.settings.preferences.catFilter);return {ok:true}};
      $('#dashSearch').value='';
      go('dashboard');render();
      check(out,'Both categories initially contribute alerts',$('#bellBadge').textContent==='2');
      $('#catFilter [data-cat="A"]').click();
      $('#catFilter [data-cat="B"]').click();
      const card=$('#items [data-id="b"]');
      check(out,'Category changes immediately refresh the badge and alert list',
        $('#bellBadge').textContent==='1'&&$('#notifPanel .notifItem')?.dataset.open==='b');
      await new Promise(resolve=>setTimeout(resolve,320));
      check(out,'Rapid filter changes persist the final choice once',writes.length===1&&writes[0]==='B');
      check(out,'Saving preferences keeps the displayed cards intact',card&&card===$('#items [data-id="b"]'));

      const pointer={clientX:80,clientY:160};
      showTip('<b>Alpha</b>',pointer);
      const label=$('#tip b');
      showTip('<b>Alpha</b>',{...pointer,clientX:120});
      check(out,'Moving within a lot reuses the tooltip label',label&&label===$('#tip b'));
      showTip('<b>Beta</b>',pointer);
      check(out,'Moving to another lot replaces the tooltip text',$('#tip').textContent==='Beta');
      const dates=['',null,'invalid','2024-02-29','2026-09-30','9999-12-31'];
      check(out,'Displayed dates match the original format including missing and invalid dates',
        dates.every(x=>fmt(x)===(x?new Date(x+'T00:00:00').toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'}):'—')));
    } finally {
      clearTimeout(prefSaveTimer);
      hideTip();
      ({db,st,prefs,dirtyBackup,stockSelId}=saved);
      desk.save=saved.save;
      $('#dashSearch').value=saved.query;
      render();go(saved.view);
    }
  },

  async tabs(out) {
    const paint = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const spy = names => { const n = {}, orig = {}; names.forEach(f => { n[f] = 0; orig[f] = window[f]; window[f] = function (...a) { n[f]++; return orig[f].apply(this, a); }; }); return { n, restore: () => names.forEach(f => window[f] = orig[f]) }; };
    const fns = ['renderItems', 'renderMonthly', 'renderExpiry', 'renderCover', 'renderStock', 'renderUsage', 'renderTop'];
    go('dashboard'); await paint();
    // Unchanged round trip: no rebuild.
    go('settings'); await paint();
    let s = spy(fns); go('dashboard'); await paint(); s.restore();
    check(out, 'returning to unchanged Dashboard skips card rebuild', s.n.renderItems === 0, s.n.renderItems);
    check(out, 'returning to unchanged Dashboard skips chart redraw', s.n.renderMonthly + s.n.renderExpiry + s.n.renderCover + s.n.renderStock === 0);
    // Data changed while away: rebuilt, new value visible.
    go('settings'); await paint();
    const it = db.items[0], oldName = it.name; it.name = oldName + ' ZZCHECK'; render();
    s = spy(fns); go('dashboard'); await paint(); s.restore();
    check(out, 'data change while away rebuilds cards', s.n.renderItems >= 1);
    check(out, 'Dashboard shows the changed data', $('#items').textContent.includes('ZZCHECK'));
    it.name = oldName; render(); await paint();
    // Visiting Charts moves the panels: charts redrawn on return, cards not.
    go('charts'); await paint(); await paint();
    s = spy(fns); go('dashboard'); await paint(); s.restore();
    check(out, 'after Charts tab, Dashboard charts are redrawn', s.n.renderMonthly >= 1 && s.n.renderStock >= 1);
    check(out, 'after Charts tab, cards are not rebuilt', s.n.renderItems === 0, s.n.renderItems);
    // Window resized while away: everything redrawn for the new size.
    go('settings'); await paint(); window.dispatchEvent(new Event('resize')); await new Promise(r => setTimeout(r, 300));
    s = spy(fns); go('dashboard'); await paint(); s.restore();
    check(out, 'resize while away redraws Dashboard', s.n.renderItems >= 1 && s.n.renderMonthly >= 1);
    // Hidden-on-Dashboard charts are not drawn there.
    go('settings'); await paint(); render();
    s = spy(fns); go('dashboard'); await paint(); s.restore();
    check(out, 'Dashboard does not draw its hidden usage/top charts', s.n.renderUsage === 0 && s.n.renderTop === 0);
  },

  async charts(out) {
    check(out, '#dashTokens removed', !$('#dashTokens'));
    check(out, '#chartsPick removed', !$('#chartsPick'));
    check(out, 'applyChartToggles removed', typeof applyChartToggles === 'undefined');
    check(out, 'renderChartsPick removed', typeof renderChartsPick === 'undefined');
    const saved = prefs.charts;
    prefs.charts = { monthly: false, expiry: false, cover: false, stock: false };
    go('dashboard'); await new Promise(r => setTimeout(r, 400));
    const bodies = { monthly: '#monthly', expiry: '#expiry', cover: '#cover', stock: '#stockChart' };
    for (const sel of Object.values(bodies)) $(sel).innerHTML = '';
    render(); await new Promise(r => setTimeout(r, 600));
    for (const [k, sel] of Object.entries(bodies)) {
      const p = $(`#dashboard .panel[data-panel=${k}]`);
      check(out, `dashboard ${k} visible despite old off flag`, p && p.offsetParent !== null);
      check(out, `dashboard ${k} re-rendered despite old off flag`, $(sel).innerHTML.trim() !== '');
    }
    go('charts'); await new Promise(r => setTimeout(r, 400));
    for (const k of ['usage', 'monthly', 'expiry', 'top', 'cover', 'stock']) {
      const p = $(`#charts .panel[data-panel=${k}]`);
      check(out, `charts tab ${k} visible`, p && p.offsetParent !== null);
    }
    go('dashboard');
    if (saved === undefined) delete prefs.charts; else prefs.charts = saved;
  },
};

export async function run(group) {
  const names = group ? [group] : Object.keys(groups);
  const out = [];
  for (const g of names) {
    if (!groups[g]) { out.push({ name: `unknown group ${g}`, pass: false }); continue; }
    try { await groups[g](out); } catch (e) { out.push({ name: `${g} threw`, pass: false, detail: e && e.stack || String(e) }); }
  }
  return { passed: out.filter(r => r.pass).length, total: out.length, failures: out.filter(r => !r.pass), results: out };
}

export { groups, check, tick };
