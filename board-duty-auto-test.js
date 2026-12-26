/* duty-month-grades-integration:20261005-1 */
(function(){'use strict';
function init(){
  var prev=document.getElementById('dutyAutoPrevMonth'),next=document.getElementById('dutyAutoNextMonth'),label=document.getElementById('dutyAutoMonthLabel'),create=document.getElementById('dutyAutoTestCreate'),preview=document.getElementById('dutyAutoTestPreview');
  if(!prev||!next||!label||!create||!preview||create.dataset.dutySimpleBound==='1')return;
  create.dataset.dutySimpleBound='1';
  var now=new Date();
  var target=new Date(now.getFullYear(),now.getMonth(),1);
  function paint(){label.textContent=target.getFullYear()+'年 '+(target.getMonth()+1)+'月';}
  paint();
  var gradeField=document.createElement('label');gradeField.className='duty-target-grade-field';
  gradeField.textContent='対象学年';
  var gradeSelect=document.createElement('select');gradeSelect.id='dutyAutoTargetGrades';
  gradeSelect.add(new Option('登録済み当番表に合わせる','auto'));
  gradeSelect.add(new Option('1・2年（2学年分）','2,1'));
  gradeSelect.add(new Option('1・2・3年（3学年分）','3,2,1'));
  gradeField.appendChild(gradeSelect);create.parentNode.insertBefore(gradeField,create);
  var gradeNote=document.createElement('p');gradeNote.className='duty-target-grade-note';
  gradeNote.textContent='切替月は固定しません。この案で確定した月から、変更後の候補もこの対象学年になります。';
  create.parentNode.insertBefore(gradeNote,create);
  gradeSelect.addEventListener('change',function(){preview.replaceChildren();preview.hidden=true;});
  prev.onclick=function(e){e.preventDefault();target=new Date(target.getFullYear(),target.getMonth()-1,1);paint();resetDaySelection();preview.replaceChildren();preview.hidden=true;};
  next.onclick=function(e){e.preventDefault();target=new Date(target.getFullYear(),target.getMonth()+1,1);paint();resetDaySelection();preview.replaceChildren();preview.hidden=true;};
  function familyKey(v){return String(v||'').normalize('NFKC').trim().split(/[\s　（(]/)[0].replace(/[父母]$/,'');}
  function displayName(v){var s=String(v||'').replace(/[父母]$/,'').trim();return s.replace(/^([^\s　（(]+)[\s　]+(.+)$/,function(_,a,b){return a+'（'+b.replace(/[（）()]/g,'')+'）';});}
  function disambiguateDuplicateFamilies(groups){Object.keys(groups).forEach(function(g){var items=Array.from(groups[g].values()),byFamily=new Map();items.forEach(function(item){var kana=String(item.kana||'').normalize('NFKC').replace(/[父母]$/,'').trim(),raw=String(item.rawName||item.name||'').replace(/[父母]$/,'').trim(),fam=String(item.family||familyKey(raw));var key=fam;if(!key&&kana)key=kana.split(/[\s　]/)[0];var arr=byFamily.get(key)||[];arr.push(item);byFamily.set(key,arr);});byFamily.forEach(function(arr,fam){if(arr.length<2)return;arr.forEach(function(item,index){var raw=String(item.rawName||item.name||'').replace(/[父母]$/,'').trim(),kana=String(item.kana||'').normalize('NFKC').replace(/[父母]$/,'').trim(),rest=raw.replace(String(fam),'').replace(/[（）()\s　]/g,'');if(!rest){var parts=kana.split(/[\s　]+/).filter(Boolean);rest=parts.length>1?parts.slice(1).join(''):'';}if(!rest)rest=String(index+1);item.name=String(fam)+'（'+rest+'）';});});});}
  function collectFamilies(members){
    var groups={'1':new Map(),'2':new Map(),'3':new Map()};
    members.forEach(function(mem){var g=String(mem?.grades?.[0]||mem?.grade||'');if(!groups[g])return;var raw=String(mem?.name||'').replace(/[父母]$/,'').trim(),n=displayName(raw),k=String(mem?.kana||n).replace(/[父母]$/,'').trim().normalize('NFKC');if(!n)return;var item=groups[g].get(k);if(!item){item={name:n,rawName:raw,family:familyKey(raw),kana:k,grade:g,memberIds:[]};groups[g].set(k,item);}if(mem.id!=null)item.memberIds.push(String(mem.id));});
    return groups;
  }
  function isExcluded(item,excluded){return excluded.some(function(ex){
    if(item.memberIds.length&&ex.memberIds.length)return item.memberIds.some(function(id){return ex.memberIds.includes(id);});
    return item.grade===ex.grade&&item.kana===ex.kana;
  });}
  var settingsApi='/.netlify/functions/site-data?section=duty-roster-settings',excluded=[],families=[],settingsReady=false,settingsDirty=false,settingsLoading=null;
  var fields=document.createElement('div');fields.id='dutyExclusionFields';
  fields.hidden=true;
  fields.innerHTML='<p>休部中などの家庭を選択してください。父母とも対象から外れ、解除するまで次回以降も適用されます。</p><div class="duty-exclusion-entry"><select id="dutyExcludedFamily" disabled><option value="">読み込み中…</option></select><button type="button" id="dutyExclusionAdd" disabled>追加</button></div><div id="dutyExclusionList"></div><button type="button" id="dutyExclusionSave" disabled>除外設定を保存</button><p id="dutyExclusionStatus" role="status" aria-live="polite"></p>';
  create.parentNode.insertBefore(fields,create);
  var exclusionHeading=document.createElement('div');exclusionHeading.className='duty-exclusion-heading';
  var exclusionLabel=document.createElement('label');exclusionLabel.htmlFor='dutyExcludedFamily';exclusionLabel.textContent='当番表から外す家庭';
  var exclusionToggle=document.createElement('button');exclusionToggle.type='button';exclusionToggle.id='dutyExclusionToggle';exclusionToggle.textContent='表示 ▼';exclusionToggle.setAttribute('aria-controls','dutyExclusionFields');exclusionToggle.setAttribute('aria-expanded','false');
  exclusionToggle.onclick=function(){fields.hidden=!fields.hidden;exclusionToggle.textContent=fields.hidden?'表示 ▼':'閉じる ▲';exclusionToggle.setAttribute('aria-expanded',String(!fields.hidden));};
  exclusionHeading.append(exclusionLabel,exclusionToggle);create.parentNode.insertBefore(exclusionHeading,fields);
  var select=fields.querySelector('select'),addEx=fields.querySelector('#dutyExclusionAdd'),saveEx=fields.querySelector('#dutyExclusionSave'),exList=fields.querySelector('#dutyExclusionList'),exStatus=fields.querySelector('#dutyExclusionStatus');
  function invalidateDraft(){preview.replaceChildren();preview.hidden=true;settingsDirty=true;exStatus.textContent='未保存です。保存後に当番表（案）を作成してください。';}
  function paintExclusions(){
    select.replaceChildren(new Option('家庭を選択',''));
    families.forEach(function(item,index){if(!isExcluded(item,excluded))select.add(new Option(item.grade+'年 '+item.rawName+' 家庭',String(index)));});
    exList.replaceChildren();
    excluded.forEach(function(item,index){var row=document.createElement('div'),name=document.createElement('span'),remove=document.createElement('button');row.className='duty-exclusion-item';name.textContent=item.grade+'年 '+item.name+' 家庭';remove.type='button';remove.textContent='解除';remove.setAttribute('aria-label',name.textContent+'の除外を解除');remove.onclick=function(){excluded.splice(index,1);invalidateDraft();paintExclusions();};row.append(name,remove);exList.append(row);});
    if(!excluded.length)exList.textContent='除外する家庭はありません。';
    select.disabled=addEx.disabled=!settingsReady;saveEx.disabled=!settingsReady||!settingsDirty;
  }
  function accessHeaders(){var access=sessionStorage.getItem('yachiyoAttendancePass')||'';return access?{'x-access-password':access}:{};}
  async function loadExclusions(){
    if(settingsLoading)return settingsLoading;
    settingsLoading=(async function(){
      await window.boardAccessReady;
      var responses=await Promise.all([fetch(settingsApi,{cache:'no-store',credentials:'same-origin',headers:accessHeaders()}),fetch('/.netlify/functions/attendance-data',{cache:'no-store',credentials:'same-origin',headers:accessHeaders()})]);
      if(responses.some(function(r){return !r.ok;}))throw new Error('除外設定を取得できませんでした。');
      var data=await responses[0].json(),att=await responses[1].json(),groups=collectFamilies(att?.data?.members||[]);
      excluded=Array.isArray(data?.data?.excludedFamilies)?data.data.excludedFamilies:[];
      families=['3','2','1'].flatMap(function(g){return Array.from(groups[g].values()).sort(function(a,b){return a.kana.localeCompare(b.kana,'ja');});});
      settingsReady=true;paintExclusions();exStatus.textContent='';
    })();
    try{await settingsLoading;}finally{settingsLoading=null;}
  }
  async function saveExclusions(){
    if(!settingsReady)throw new Error('除外設定の読み込みが完了していません。ページを再読み込みしてください。');
    if(!settingsDirty)return;
    var password=document.getElementById('densukeAdminPanel')?.dataset.adminPassword||'';
    if(!password)throw new Error('管理画面を開き直してください。');
    fields.querySelectorAll('button,select').forEach(function(el){el.disabled=true;});
    try{var response=await fetch(settingsApi,{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json','x-admin-password':password},body:JSON.stringify({data:{excludedFamilies:excluded}})}),body=await response.json();if(!response.ok)throw new Error(body.error||'除外設定を保存できませんでした。');settingsDirty=false;exStatus.textContent='保存しました。次回以降の自動作成にも適用されます。';}
    finally{paintExclusions();}
  }
  addEx.onclick=function(){if(select.value==='')return;var item=families[Number(select.value)];if(!item||isExcluded(item,excluded))return;excluded.push({grade:item.grade,name:item.rawName,kana:item.kana,memberIds:item.memberIds.slice()});invalidateDraft();paintExclusions();};
  saveEx.onclick=async function(){create.disabled=true;try{await saveExclusions();}catch(err){exStatus.textContent=err.message;}finally{create.disabled=false;}};
  loadExclusions().catch(function(){exStatus.textContent='除外設定を読み込めませんでした。ページを再読み込みしてください。';});
  // Continue the original rotation, without applying one-off duty exchanges.
  function nextDutyPosition(images,year,month,grade,list){
    var key=function(value){return window.DutyRosterData.nameKey(value);};
    var tables=images.filter(function(image){return image&&image.testMode!==true;}).map(window.DutyRosterData.tableForImage).filter(function(table){
      return table&&table.temporary!==true&&Number(table.year)*12+Number(table.month)<year*12+month&&
        (table.grades||[2,1]).map(String).includes(String(grade))&&Array.isArray(table.rows)&&table.rows.length;
    }).sort(function(a,b){return (Number(b.year)*12+Number(b.month))-(Number(a.year)*12+Number(a.month));});
    if(!tables.length)throw new Error(grade+'年の前月以前の当番表が見つかりません。開始順を確認してください。');
    var table=tables[0],column=2+(table.grades||[2,1]).map(String).indexOf(String(grade))*2;
    var rows=table.rows.slice().sort(function(a,b){return Number(b[0])-Number(a[0]);});
    for(var r=0;r<rows.length;r++){
      for(var slot=1;slot>=0;slot--){
        var name=key(rows[r][column+slot]);
        if(!name)continue;
        var matches=list.map(function(item,index){return {name:key(item.name),index:index};}).filter(function(item){return item.name===name;});
        // Older tables sometimes omit a given name; accept only a unique match.
        if(!matches.length)matches=list.map(function(item,index){return {name:key(item.name),index:index};}).filter(function(item){return item.name.startsWith(name)||name.startsWith(item.name);});
        if(matches.length>1)throw new Error(grade+'年の「'+name+'」を名簿と照合できません。担当順を確認してください。');
        if(matches.length===1)return (matches[0].index+1)%list.length;
      }
    }
    throw new Error(grade+'年の前月末の担当者を名簿と照合できません。担当順を確認してください。');
  }
  function holidays(year){var s=new Set(),add=(m,d)=>s.add(year+'-'+String(m).padStart(2,'0')+'-'+String(d).padStart(2,'0')),nth=(m,n)=>1+((8-new Date(year,m-1,1).getDay())%7)+(n-1)*7;add(1,1);add(1,nth(1,2));add(2,11);add(2,23);add(3,Math.floor(20.8431+.242194*(year-1980)-Math.floor((year-1980)/4)));add(4,29);add(5,3);add(5,4);add(5,5);add(7,nth(7,3));add(8,11);add(9,nth(9,3));add(9,Math.floor(23.2488+.242194*(year-1980)-Math.floor((year-1980)/4)));add(10,nth(10,2));add(11,3);add(11,23);return s;}
  function defaultDutyDays(year,month){
    var hs=holidays(year),out=[],prefix=year+'-'+String(month).padStart(2,'0')+'-';
    for(var d=1;d<=new Date(year,month,0).getDate();d++){
      var dt=new Date(year,month-1,d),date=prefix+String(d).padStart(2,'0');
      if(dt.getDay()===0||dt.getDay()===6||hs.has(date))out.push(d);
    }
    return out;
  }
  var selectedDays=new Set(),addedWeekdays=new Set();
  var daySelection=document.createElement('div');daySelection.className='duty-day-selection';
  daySelection.innerHTML='<div class="duty-day-selection-head"><b>対象日を選択</b><span id="dutyDaySelectionCount">選択中：0日</span></div><p>土日祝を最初から選択しています。不要な日は外し、必要な平日だけ追加してください。</p><div id="dutyDaySelectionList" class="duty-day-selection-list"></div><button id="dutyAddWeekdayToggle" class="duty-day-add" type="button" aria-expanded="false">＋ 平日を追加</button><div id="dutyAddWeekdayFields" class="duty-day-add-fields" hidden><select id="dutyAddWeekdayDate" aria-label="追加する平日"></select><button id="dutyAddWeekdayButton" type="button">追加</button><p id="dutyAddWeekdayStatus" role="status" aria-live="polite"></p></div>';
  create.parentNode.insertBefore(daySelection,create);
  var dayList=daySelection.querySelector('#dutyDaySelectionList'),dayCount=daySelection.querySelector('#dutyDaySelectionCount'),weekdayToggle=daySelection.querySelector('#dutyAddWeekdayToggle'),weekdayFields=daySelection.querySelector('#dutyAddWeekdayFields'),weekdayDate=daySelection.querySelector('#dutyAddWeekdayDate'),weekdayAdd=daySelection.querySelector('#dutyAddWeekdayButton'),weekdayStatus=daySelection.querySelector('#dutyAddWeekdayStatus');
  function invalidateDayDraft(){preview.replaceChildren();preview.hidden=true;}
  function dutyDayLabel(day){
    var dt=new Date(target.getFullYear(),target.getMonth(),day),names=['日','月','火','水','木','金','土'];
    return day+'日（'+names[dt.getDay()]+'）';
  }
  function renderDaySelection(){
    var defaults=defaultDutyDays(target.getFullYear(),target.getMonth()+1),all=Array.from(new Set(defaults.concat(Array.from(addedWeekdays)))).sort(function(a,b){return a-b;});
    dayList.replaceChildren();
    all.forEach(function(day){
      var row=document.createElement('div');row.className='duty-day-option'+(addedWeekdays.has(day)?' is-weekday':'');
      var label=document.createElement('label'),check=document.createElement('input'),text=document.createElement('span');
      check.type='checkbox';check.checked=selectedDays.has(day);check.value=String(day);text.textContent=dutyDayLabel(day);
      check.onchange=function(){if(check.checked)selectedDays.add(day);else selectedDays.delete(day);dayCount.textContent='選択中：'+selectedDays.size+'日';invalidateDayDraft();};
      label.append(check,text);row.append(label);
      if(addedWeekdays.has(day)){
        var remove=document.createElement('button');remove.type='button';remove.textContent='削除';remove.setAttribute('aria-label',dutyDayLabel(day)+'を削除');
        remove.onclick=function(){addedWeekdays.delete(day);selectedDays.delete(day);renderDaySelection();invalidateDayDraft();};
        row.append(remove);
      }
      dayList.append(row);
    });
    dayCount.textContent='選択中：'+selectedDays.size+'日';
    renderWeekdayOptions();
  }
  function renderWeekdayOptions(){
    var y=target.getFullYear(),mo=target.getMonth()+1,prefix=y+'-'+String(mo).padStart(2,'0')+'-',defaults=new Set(defaultDutyDays(y,mo));
    weekdayDate.replaceChildren(new Option(mo+'月の平日を選択',''));
    for(var day=1;day<=new Date(y,mo,0).getDate();day++){
      if(!defaults.has(day)&&!addedWeekdays.has(day))weekdayDate.add(new Option(mo+'月'+dutyDayLabel(day),prefix+String(day).padStart(2,'0')));
    }
    weekdayDate.disabled=weekdayDate.options.length===1;
    weekdayAdd.disabled=weekdayDate.disabled||!weekdayDate.value;
  }
  weekdayDate.onchange=function(){weekdayAdd.disabled=!weekdayDate.value;weekdayStatus.textContent='';};
  function resetDaySelection(){
    var y=target.getFullYear(),mo=target.getMonth()+1;
    addedWeekdays=new Set();selectedDays=new Set(defaultDutyDays(y,mo));
    weekdayStatus.textContent='';
    weekdayFields.hidden=true;weekdayToggle.textContent='＋ 平日を追加';weekdayToggle.setAttribute('aria-expanded','false');
    renderDaySelection();
  }
  weekdayToggle.onclick=function(){
    weekdayFields.hidden=!weekdayFields.hidden;weekdayToggle.textContent=weekdayFields.hidden?'＋ 平日を追加':'平日追加を閉じる ▲';weekdayToggle.setAttribute('aria-expanded',String(!weekdayFields.hidden));
  };
  weekdayAdd.onclick=function(){
    weekdayStatus.textContent='';
    var value=weekdayDate.value,parts=value.split('-').map(Number),y=target.getFullYear(),mo=target.getMonth()+1;
    if(parts.length!==3||parts[0]!==y||parts[1]!==mo){weekdayStatus.textContent='対象月の平日を選択してください。';return;}
    var day=parts[2],dt=new Date(y,mo-1,day);
    if(dt.getDay()===0||dt.getDay()===6||holidays(y).has(value)){weekdayStatus.textContent='土日祝は上の一覧から選択してください。';return;}
    addedWeekdays.add(day);selectedDays.add(day);weekdayDate.value='';weekdayStatus.textContent=dutyDayLabel(day)+'を追加しました。';renderDaySelection();invalidateDayDraft();
  };
  resetDaySelection();
  create.onclick=async function(e){
    e.preventDefault();create.disabled=true;create.textContent='作成中…';preview.hidden=false;preview.innerHTML='<div class="duty-simple-status">名簿・スケジュールを確認しています…</div>';
    try{
      if(!settingsReady)await loadExclusions();
      await saveExclusions();
      fields.querySelectorAll('button,select').forEach(function(el){el.disabled=true;});
      var headers={},access=sessionStorage.getItem('yachiyoAttendancePass')||'';if(access)headers['x-access-password']=access;
      var results=await Promise.all([
        fetch('/.netlify/functions/attendance-data',{cache:'no-store',credentials:'same-origin',headers:headers}),
        fetch('/.netlify/functions/site-data?section=players',{cache:'no-store',credentials:'same-origin'}),
        fetch('/.netlify/functions/site-data?section=schedule',{cache:'no-store',credentials:'same-origin'}),
        fetch('/.netlify/functions/duty-change-requests',{cache:'no-store',credentials:'same-origin',headers:headers}),
        fetch('/.netlify/functions/site-data?section=duty-roster',{cache:'no-store',credentials:'same-origin',headers:headers})
      ]);
      if(results.slice(0,3).some(r=>!r.ok))throw new Error('必要なデータを取得できませんでした。');
      var att=await results[0].json(),pj=await results[1].json(),sj=await results[2].json(),requestSettings=results[3].ok?await results[3].json():{},members=att?.data?.members||[],players=Array.isArray(pj?.data)?pj.data:[],schedule=Array.isArray(sj?.data)?sj.data:[];
      var groups=collectFamilies(members),pc={'1':0,'2':0,'3':0};
      players.forEach(function(p){var m=String(p?.grade||'').match(/^([123])年/);if(m)pc[m[1]]++;});
      disambiguateDuplicateFamilies(groups);
      var y=target.getFullYear(),mo=target.getMonth()+1,active=(gradeSelect.value==='auto'?window.getDutyRosterGradesForMonth(y,mo):gradeSelect.value.split(',')).map(String),bad=active.filter(g=>groups[g].size!==pc[g]);
      if(bad.length){preview.innerHTML='<div class="duty-simple-error"><b>人数が一致しません</b><br>'+bad.map(g=>g+'年：選手'+pc[g]+'名／家庭'+groups[g].size+'家庭').join('<br>')+'</div>';return;}
      // 保護者出欠の登録名を正として使用。末尾の「父／母」と表示用の括弧だけ外し、中の識別文字は残す。
      var lists={};active.forEach(function(g){
        lists[g]=Array.from(groups[g].values()).filter(function(item){return !isExcluded(item,excluded);}).map(function(item){
          var rosterName=String(item.rawName||item.name||'').replace(/[父母]$/,'').replace(/[（）()]/g,'').trim();
          return Object.assign({},item,{name:rosterName});
        }).sort(function(a,b){return a.kana.localeCompare(b.kana,'ja')});
      });
      var empty=active.filter(function(g){return !lists[g].length;});if(empty.length)throw new Error(empty.join('・')+'年の当番対象が0家庭です。除外設定を確認してください。');
      if(!results[4].ok)throw new Error('前月の当番表を取得できませんでした。再度作成してください。');
      var rosterHistory=await results[4].json(),pos={};
      active.forEach(function(g){pos[g]=nextDutyPosition(rosterHistory?.data?.images||[],y,mo,g,lists[g]);});
      var prefix=y+'-'+String(mo).padStart(2,'0')+'-',events=schedule.filter(ev=>String(ev?.date||'').startsWith(prefix)),days=Array.from(selectedDays).sort(function(a,b){return a-b;}),satoyama=new Set();
      if(!days.length)throw new Error('対象日を1日以上選択してください。');
      days.forEach(function(d){var dt=new Date(y,mo-1,d),date=prefix+String(d).padStart(2,'0'),evs=events.filter(ev=>ev.date===date),saturdayOrdinal=Math.ceil(d/7);if((dt.getDay()===6&&(saturdayOrdinal===2||saturdayOrdinal===4))||evs.some(ev=>/里山/.test(String(ev.title||'')+' '+String(ev.note||'')+' '+String(ev.memo||''))))satoyama.add(d);});
      var rows=days.map(function(d){var dt=new Date(y,mo-1,d),r=[d,['日','月','火','水','木','金','土'][dt.getDay()]];active.forEach(function(g){for(var z=0;z<2;z++){r.push(lists[g][pos[g]%lists[g].length].name);pos[g]++;}});return r;});
      // 保存画像はA4横（297:210）に近い比率で作成し、印刷時の余白を抑える。
      var canvas=document.createElement('canvas');canvas.width=1400;canvas.height=990;var ctx=canvas.getContext('2d');if(!ctx)throw new Error('画像を生成できませんでした。');
      ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
      var totalW=1310,left=Math.round((canvas.width-totalW)/2),top=30,monthW=125,dateW=90,dowW=90,dataW=(totalW-monthW-dateW-dowW)/(active.length*2),headerH=56;
      var x=[left,left+monthW,left+monthW+dateW,left+monthW+dateW+dowW];
      for(var ci=0;ci<active.length*2;ci++)x.push(x[3]+dataW*(ci+1));
      ctx.strokeStyle='#20252b';ctx.lineWidth=2;
      ctx.fillStyle='#079b51';ctx.fillRect(left,top,totalW,headerH);
      ctx.strokeRect(left,top,totalW,headerH);
      // ヘッダーも本文と同じ列境界で罫線を入れる。
      [x[1],x[2],x[3],...active.slice(1).map(function(_,i){return x[5+i*2];})].forEach(function(v){ctx.beginPath();ctx.moveTo(v,top);ctx.lineTo(v,top+headerH);ctx.stroke();});
      ctx.fillStyle='#071426';ctx.font='700 26px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
      ctx.fillText(y+'年',left+monthW/2,top+headerH/2);ctx.fillText('日付',x[1]+dateW/2,top+headerH/2);ctx.fillText('曜日',x[2]+dowW/2,top+headerH/2);
      active.forEach(function(g,i){ctx.fillText(g+'年',(x[3+i*2]+x[5+i*2])/2,top+headerH/2);});
      // 月ごとの行数に合わせて行高を自動調整。注記まで含めてA4横1枚に自然に収める。
      var noteBlockH=215,bottomMargin=25,availableRowsH=canvas.height-top-headerH-noteBlockH-bottomMargin;
      var rowTop=top+headerH,rowH=Math.max(36,Math.min(60,Math.floor(availableRowsH/Math.max(rows.length,1)))),monthBottom=rowTop+rows.length*rowH;
      ctx.fillStyle='#fff';ctx.fillRect(left,rowTop,monthW,rows.length*rowH);ctx.strokeRect(left,rowTop,monthW,rows.length*rowH);
      ctx.fillStyle='#071426';ctx.font='700 30px sans-serif';ctx.fillText(mo+'月',left+monthW/2,rowTop+rows.length*rowH/2);
      rows.forEach(function(r,ri){
        var yy=rowTop+ri*rowH;ctx.fillStyle=satoyama.has(r[0])?'#fff200':'#fff';ctx.fillRect(x[1],yy,totalW-monthW,rowH);
        for(var cidx=1;cidx<3+active.length*2;cidx++)ctx.strokeRect(x[cidx],yy,x[cidx+1]-x[cidx],rowH);
        ctx.font='700 '+Math.max(19,Math.min(25,Math.floor(rowH*.42)))+'px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
        r.forEach(function(t,i){
          if(i===0){ctx.fillStyle=r[1]==='日'?'#c73535':r[1]==='土'?'#2c67a8':'#071426';ctx.fillText(String(t),x[1]+dateW/2,yy+rowH/2);}
          else if(i===1){ctx.fillStyle=t==='日'?'#c73535':t==='土'?'#2c67a8':'#071426';ctx.fillText(String(t),x[2]+dowW/2,yy+rowH/2);}
          else{ctx.fillStyle='#071426';var cx=x[i+1]+(x[i+2]-x[i+1])/2;if(active.length===3)ctx.fillText(String(t),cx,yy+rowH/2,dataW-12);else ctx.fillText(String(t),cx,yy+rowH/2);}
        });
      });
      var noteY=monthBottom+28,tokenMode=(requestSettings&&requestSettings.partnerApprovalEnabled===true&&(y>2026||(y===2026&&mo>=11)));ctx.textAlign='left';ctx.textBaseline='alphabetic';ctx.fillStyle='#071426';ctx.font='700 20px sans-serif';
      ctx.fillText('☆　都合によりお当番の交代は可能です。その際は、下記のご対応をお願いいたします。',left+25,noteY);
      ctx.font='600 18px sans-serif';
      ctx.fillText('① サイト内の「当番変更申請」より申請してください。',left+100,noteY+32);
      if(tokenMode){
        ctx.fillText('② 申請後は、変更後のご家庭へ個別LINEで承認リンクを送ってください。',left+100,noteY+62);
        ctx.fillText('③ 変更後のご家庭の方が承認リンクから承認すると、当番表へ自動反映されます。',left+100,noteY+92);
        ctx.fillText('④ 母小屋のドア裏に提示されている紙の当番表を、赤字で修正をお願いいたします。',left+100,noteY+122);
        ctx.font='700 20px sans-serif';ctx.fillText('☆　黄色の日は里山活動日になります。車の駐車場所に必ず気を付けてください。',left+25,noteY+174);
      }else{
        ctx.fillText('② 申請後は、全体LINEでの共有も併せてお願いいたします。',left+100,noteY+62);
        ctx.fillText('③ 母小屋のドア裏に提示されている紙の当番表を、赤字で修正をお願いいたします。',left+100,noteY+92);
        ctx.font='700 20px sans-serif';ctx.fillText('☆　黄色の日は里山活動日になります。車の駐車場所に必ず気を付けてください。',left+25,noteY+148);
      }
      var src=canvas.toDataURL('image/png');
      preview.innerHTML='';var title=document.createElement('b');title.textContent=y+'年'+mo+'月 当番表（案）';var img=document.createElement('img');img.className='duty-simple-image';img.src=src;img.alt=title.textContent;var actions=document.createElement('div');actions.className='duty-simple-actions';var dl=document.createElement('button');dl.type='button';dl.textContent='画像を保存';dl.onclick=async function(){
        var filename='当番表_'+y+'年'+String(mo).padStart(2,'0')+'月_案.png';
        try{
          var blob=await new Promise(function(resolve,reject){canvas.toBlob(function(b){b?resolve(b):reject(new Error('画像変換に失敗しました'));},'image/png');});
          var file=new File([blob],filename,{type:'image/png'});
          if(navigator.share&&navigator.canShare&&navigator.canShare({files:[file]})){await navigator.share({files:[file],title:filename});return;}
          var url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=filename;document.body.appendChild(a);a.click();a.remove();setTimeout(function(){URL.revokeObjectURL(url);},1500);
        }catch(err){
          if(err&&err.name==='AbortError')return;
          var w=window.open(src,'_blank');if(!w)alert('画像を開けませんでした。画像を長押しして保存してください。');
        }
      };
      var detail=document.createElement('button');detail.type='button';detail.textContent='詳細を見る';detail.onclick=function(){var box=preview.querySelector('.duty-simple-detail');box.hidden=!box.hidden;};var confirmBtn=document.createElement('button');confirmBtn.type='button';confirmBtn.textContent='この案で確定';confirmBtn.onclick=async function(){
        if(!window.confirmGeneratedDutyRoster){alert('当番表の登録機能を読み込めませんでした。ページを再読み込みしてください。');return;}
        if(!confirm(y+'年'+mo+'月の当番表をこの案で確定・登録しますか？'))return;
        confirmBtn.disabled=true;confirmBtn.textContent='登録中…';
        try{
          var ok=await window.confirmGeneratedDutyRoster({name:'当番表_'+y+'年'+String(mo).padStart(2,'0')+'月.png',data:src,testMode:false,table:{year:y,month:mo,grades:active.map(Number),activityDays:Array.from(satoyama),rows:rows}});
          if(ok){confirmBtn.textContent='確定済み';confirmBtn.disabled=true;}
          else{confirmBtn.textContent='この案で確定';confirmBtn.disabled=false;}
        }catch(err){confirmBtn.textContent='この案で確定';confirmBtn.disabled=false;alert(err?.message||'当番表を登録できませんでした。');}
      };confirmBtn.style.setProperty('color','#d4af37','important');confirmBtn.style.setProperty('-webkit-text-fill-color','#d4af37','important');confirmBtn.style.fontWeight='900';actions.append(dl,detail,confirmBtn);var detailBox=document.createElement('div');detailBox.className='duty-simple-detail';detailBox.hidden=true;detailBox.textContent='当番対象：'+active.map(function(g){return g+'年 '+lists[g].length+'家庭（除外 '+(groups[g].size-lists[g].length)+'家庭）';}).join('／')+'　／　選手数と家庭数：一致　／　対象日：'+days.length+'日（選択した日のみ）　／　黄色：里山活動日';preview.append(title,img,actions,detailBox);
    }catch(err){preview.innerHTML='<div class="duty-simple-error"><b>作成できませんでした</b><br>'+String(err?.message||err)+'</div>';}
    finally{create.disabled=false;create.textContent='当番表（案）を作成';paintExclusions();}
  };
}

function initTemporaryDuty(){
  var open=document.getElementById('temporaryDutyCreateBtn'),box=document.getElementById('temporaryDutyBuilder'),rows=document.getElementById('temporaryDutyRows'),add=document.getElementById('temporaryDutyAddDate'),make=document.getElementById('temporaryDutyPreview'),result=document.getElementById('temporaryDutyResult');
  if(!open||!box||!rows||!add||!make||!result||open.dataset.bound==='1')return;open.dataset.bound='1';
  const format=document.getElementById('temporaryDutyFormat'),note=document.getElementById('temporaryDutyNote');
  const hint=document.getElementById('temporaryDutyHint'),noteField=document.getElementById('temporaryDutyNoteField');
  const shifts=['午前','午後'];
  const split=()=>format.value==='shifts';
  var pendingDetails=[];
  function clearPreview(){
    result.hidden=true;
    pendingDetails=[];
  }
  rows.addEventListener('input',clearPreview);
  rows.addEventListener('change',clearPreview);
  function row(){
    var d=document.createElement('div');d.className='temporary-duty-row';
    d.innerHTML='<label class="tmp-date-field"><span class="tmp-field-label">日付</span><input type="date" class="tmp-date" aria-label="日付"></label><div class="tmp-grade-field"><span class="tmp-field-label">対象学年（複数選択可）</span><div class="tmp-grade-options"><label class="tmp-grade-option"><input type="checkbox" value="3"><span>3年</span></label><label class="tmp-grade-option"><input type="checkbox" value="2" checked><span>2年</span></label><label class="tmp-grade-option"><input type="checkbox" value="1" checked><span>1年</span></label></div><div class="tmp-grade-names"></div></div><label class="tmp-slot-field"><span class="tmp-field-label">時間帯</span><select class="tmp-slot" aria-label="時間帯"><option value="午前">午前</option><option value="午後">午後</option><option value="終日" selected>終日</option></select></label><button type="button" class="tmp-remove">削除</button>';
    const gradeNames=d.querySelector('.tmp-grade-names');
    const checkboxes=Array.from(d.querySelectorAll('.tmp-grade-option input'));
    const fields=checkboxes.map(function(checkbox){
      return shifts.map(function(shift,index){
        const field=document.createElement('label');
        field.className='tmp-assignee-field';
        const caption=document.createElement('span');
        caption.className='tmp-field-label';
        const input=document.createElement('input');
        input.type='text';input.className='tmp-assignee';input.dataset.grade=checkbox.value;
        input.dataset.position=String(index);input.autocomplete='off';input.maxLength=60;
        field.append(caption,input);
        return {field,caption,checkbox,shift,index};
      });
    });
    function updateFields(){
      const shiftLayout=split();
      d.querySelector('.tmp-slot-field').hidden=shiftLayout;
      const ordered=shiftLayout?shifts.flatMap((_,i)=>fields.map(pair=>pair[i])):fields.flat();
      ordered.forEach(function({field,caption,checkbox,shift,index}){
        field.hidden=!checkbox.checked;
        caption.textContent=shiftLayout?shift+'・'+checkbox.value+'年':checkbox.value+'年・担当者'+(index+1);
        gradeNames.appendChild(field);
      });
    }
    d.addEventListener('duty-format-change',updateFields);
    checkboxes.forEach(checkbox=>checkbox.addEventListener('change',updateFields));
    updateFields();
    d.querySelector('.tmp-remove').onclick=function(){d.remove();clearPreview();};
    rows.appendChild(d);
    clearPreview();
  }
  function weekday(year,month,day){return ['日','月','火','水','木','金','土'][new Date(year,month-1,day).getDay()];}
  function makeCanvas(group){
    var entries=group.entries.slice().sort(function(a,b){return a.day-b.day}),canvas=document.createElement('canvas');
    canvas.width=1200;canvas.height=Math.max(460,190+entries.length*76+80);
    var ctx=canvas.getContext('2d');if(!ctx)throw new Error('臨時当番表の画像を生成できませんでした。');
    ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.fillStyle='#071426';ctx.fillRect(0,0,canvas.width,116);
    ctx.fillStyle='#d4af37';ctx.font='900 42px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText('臨時当番表',canvas.width/2,45);
    ctx.fillStyle='#fff';ctx.font='700 24px sans-serif';ctx.fillText(group.year+'年'+group.month+'月　'+group.grades.join('・')+'年生',canvas.width/2,86);
    var left=45,top=140,totalW=1110,rowH=70,fixed=[130,100,140],personW=(totalW-fixed[0]-fixed[1]-fixed[2])/(group.grades.length*2),cols=fixed.concat(Array(group.grades.length*2).fill(personW)),headers=['日付','曜日','区分'];
    group.grades.forEach(function(grade){headers.push(grade+'年①',grade+'年②');});
    var x=left;ctx.font='800 22px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
    headers.forEach(function(header,index){ctx.fillStyle='#079b51';ctx.fillRect(x,top,cols[index],52);ctx.strokeStyle='#20252b';ctx.lineWidth=2;ctx.strokeRect(x,top,cols[index],52);ctx.fillStyle='#fff';ctx.font=index>=3?'800 19px sans-serif':'800 22px sans-serif';ctx.fillText(header,x+cols[index]/2,top+26,cols[index]-10);x+=cols[index];});
    entries.forEach(function(entry,index){
      var y=top+52+index*rowH,values=[entry.month+'/'+entry.day,entry.weekday,entry.slot];
      group.grades.forEach(function(grade){values.push(entry.namesByGrade[grade][0],entry.namesByGrade[grade][1]);});
      var xx=left;values.forEach(function(value,column){ctx.fillStyle='#fff';ctx.fillRect(xx,y,cols[column],rowH);ctx.strokeStyle='#cbd2da';ctx.strokeRect(xx,y,cols[column],rowH);ctx.fillStyle=column===0||column===1?(entry.weekday==='日'?'#c73535':entry.weekday==='土'?'#2c67a8':'#071426'):'#071426';ctx.font=column>=3?'800 23px sans-serif':'700 22px sans-serif';ctx.fillText(String(value),xx+cols[column]/2,y+rowH/2,cols[column]-12);xx+=cols[column];});
    });
    var footY=top+52+entries.length*rowH+38;ctx.fillStyle='#596474';ctx.font='600 18px sans-serif';ctx.textAlign='left';ctx.fillText('※ 急な練習・大会などで追加した臨時のお当番です。',left,footY);
    return canvas.toDataURL('image/png');
  }
  function detailForGroup(group,batchId){
    const entries=group.entries.slice().sort((a,b)=>a.day-b.day);
    const table={year:group.year,month:group.month,grades:group.grades.map(Number),activityDays:[],temporary:true,
      rows:entries.map(function(entry){
        const cells=[entry.day,entry.weekday];
        group.grades.forEach(grade=>cells.push(...entry.namesByGrade[grade]));
        return cells;
      })};
    if(split()){
      table.splitShifts=true;table.sheetGroup=batchId;table.sheetNote=note.value.trim();
    }else{
      table.slots=Object.fromEntries(entries.map(entry=>[entry.day,entry.slot]));
    }
    const name='臨時当番表_'+group.year+'年'+group.month+'月_'+group.grades.join('-')+'年_'+entries[0].day+'日.png';
    const data=split()?window.DutyShiftSheet.original(window.DutyShiftSheet.layout([table])):makeCanvas(group);
    return {name,data,table};
  }
  format.addEventListener('change',function(){
    noteField.hidden=!split();
    hint.textContent=split()?'担当者を午前・午後の順に入力してください。未定の枠は空欄で掲載できます。':'日付と時間帯を選び、学年ごとに担当者2名を入力してください。';
    Array.from(rows.children).forEach(row=>row.dispatchEvent(new Event('duty-format-change')));
    clearPreview();
  });
  note.addEventListener('input',clearPreview);
  open.onclick=function(){box.hidden=!box.hidden;open.textContent=box.hidden?'＋ 臨時当番表を作成':'臨時当番表を閉じる ▲';if(!box.hidden&&!rows.children.length)row();};
  add.onclick=row;
  make.onclick=function(){
    var raw=Array.from(rows.querySelectorAll('.temporary-duty-row')),entries=[],seen=new Set();
    for(var i=0;i<raw.length;i++){
      var r=raw[i],date=r.querySelector('.tmp-date').value,grades=Array.from(r.querySelectorAll('.tmp-grade-option input:checked')).map(function(input){return input.value;}),slot=r.querySelector('.tmp-slot').value,namesByGrade={};
      if(!date){alert((i+1)+'行目の日付を選択してください。');return;}
      if(!grades.length){alert((i+1)+'行目の対象学年を1つ以上選択してください。');return;}
      for(var g=0;g<grades.length;g++){
        var grade=grades[g],inputs=r.querySelectorAll('.tmp-assignee[data-grade="'+grade+'"]');
        namesByGrade[grade]=[];
        for(var person=0;person<inputs.length;person++){
          var name=inputs[person].value.trim();
          if(!name&&!split()){alert((i+1)+'行目の'+grade+'年の担当者'+(person+1)+'を入力してください。');inputs[person].focus();return;}
          namesByGrade[grade].push(name||'—');
        }
      }
      var parts=date.split('-').map(Number),dt=new Date(parts[0],parts[1]-1,parts[2]);if(dt.getFullYear()!==parts[0]||dt.getMonth()+1!==parts[1]||dt.getDate()!==parts[2]){alert((i+1)+'行目の日付を確認してください。');return;}
      for(var g2=0;g2<grades.length;g2++){var duplicate=date+'|'+grades[g2];if(seen.has(duplicate)){alert('同じ日・同じ学年は1件までです。'+date+' '+grades[g2]+'年を確認してください。');return;}seen.add(duplicate);}
      entries.push({date:date,year:parts[0],month:parts[1],day:parts[2],weekday:weekday(parts[0],parts[1],parts[2]),grades:grades,slot:slot,namesByGrade:namesByGrade});
    }
    if(!entries.length){alert('臨時当番を1件以上入力してください。');return;}
    var groups=new Map();entries.forEach(function(entry){var key=entry.year+'-'+entry.month+'-'+entry.grades.join(','),group=groups.get(key)||{year:entry.year,month:entry.month,grades:entry.grades.slice(),entries:[]};group.entries.push(entry);groups.set(key,group);});
    const batchId=crypto.randomUUID?.()||'shifts-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
    pendingDetails=Array.from(groups.values(),group=>detailForGroup(group,batchId));
    result.replaceChildren();result.hidden=false;
    var heading=document.createElement('b');heading.textContent='臨時当番表（案）';result.appendChild(heading);
    let previews=pendingDetails;
    if(split()&&pendingDetails.length>1){
      const sheet=window.DutyShiftSheet.layout(pendingDetails.map(detail=>detail.table));
      previews=[{data:window.DutyShiftSheet.original(sheet)}];
    }
    previews.forEach(function(detail){
      const card=document.createElement('div');card.className='temporary-duty-preview-item';
      const img=document.createElement('img');img.src=detail.data;img.alt='臨時当番表の作成案';
      card.appendChild(img);result.appendChild(card);
    });
    var confirmBtn=document.createElement('button');confirmBtn.type='button';confirmBtn.className='temporary-duty-confirm';confirmBtn.textContent='この臨時当番表を確定';
    confirmBtn.onclick=async function(){
      if(!window.confirmTemporaryDutyRosters){alert('臨時当番表の登録機能を読み込めませんでした。ページを再読み込みしてください。');return;}
      if(!confirm('この臨時当番表を確定・登録しますか？'))return;
      confirmBtn.disabled=true;confirmBtn.textContent='登録中…';
      try{var ok=await window.confirmTemporaryDutyRosters(pendingDetails);if(ok){confirmBtn.textContent='登録済み';make.disabled=false;}}
      catch(err){confirmBtn.disabled=false;confirmBtn.textContent='この臨時当番表を確定';alert(err?.message||'臨時当番表を登録できませんでした。');}
    };
    result.appendChild(confirmBtn);
  };
}

function boot(){init();initTemporaryDuty();setTimeout(function(){init();initTemporaryDuty();},250);setTimeout(function(){init();initTemporaryDuty();},1000);}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
})();
