import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import policy from '../netlify/duty-grade-policy.cjs';

const auto=readFileSync(new URL('../board-duty-auto-test.js',import.meta.url),'utf8');
const roster=readFileSync(new URL('../board-duty-roster.js',import.meta.url),'utf8');
const board=readFileSync(new URL('../board.html',import.meta.url),'utf8');
const site=readFileSync(new URL('../netlify/functions/site-data.mjs',import.meta.url),'utf8');

test('temporary duty builder creates a real saved roster path instead of a placeholder',()=>{
  for(const token of ['initTemporaryDuty','temporaryDutyCreateBtn','confirmTemporaryDutyRosters','temporary:true','この臨時当番表を確定'])assert(auto.includes(token)||roster.includes(token),token);
  assert(!auto.includes('画像生成・確定保存は次の段階で接続します'));
});

test('the existing duty image control always posts the original without OCR or date fields',()=>{
  const form=board.match(/<section id="temporaryDutyPhotoPost"[\s\S]*?<\/section>/)?.[0];
  assert(form);
  assert.match(form,/id="dutyRosterImageInput"/);
  assert.match(form,/id="saveDutyRosterBtn"/);
  assert.doesNotMatch(form,/dutyImageReview|type="date"|<select/);
  const temporary=board.indexOf('id="temporaryDutyCreateBtn"'),monthly=board.indexOf('id="monthlyDutyImageImport"');
  assert(temporary>board.indexOf(form)&&monthly>=0&&monthly<board.indexOf(form));
  assert.equal((board.match(/id="dutyRosterImageInput"/g)||[]).length,1);
  assert.match(roster,/photoButton\.addEventListener\('click',postTemporaryPhotos\)/);
  assert.doesNotMatch(roster.match(/async function postTemporaryPhotos\(\)[\s\S]*?let reviewedImages/)[0],/readDutyImage|addImages/);
  assert.match(board,/class="duty-manual-upload"/);
  assert.match(board,/<script\s+src="\.\/board-duty-roster\.js\?v=[^"\s]+"><\/script>/);
  assert.match(board,/duty-grade-policy\.js\?v=20261103-temp-roster1/);
});

test('a posted photo survives normalization and retry without creating dates or assignees',async()=>{
  const data=readFileSync(new URL('../duty-roster-data.js',import.meta.url),'utf8');
  const photo={id:'duty-photo-1',imageOnly:true,table:null,name:'年末年始.png',data:'data:image/png;base64,AA==',src:''};
  const initial={initialized:true,images:[],changes:[]};
  let stored=initial,writes=0;
  const ctx={window:{},API:'/roster',requestHeaders:()=>({}),showSaveNotice(){},render(){},saveCache(){},
    fetch:async()=>({ok:true,json:async()=>({data:stored,rosterVersion:'v1'})}),
    persist:async(msg,update,announce,version)=>{
      assert.equal(version,'v1');writes++;stored={...initial,images:[...ctx.images]};
    },canViewRoster:()=>true};
  vm.runInNewContext(data,ctx);
  const section=(start,end)=>roster.slice(roster.indexOf(start),roster.indexOf(end));
  vm.runInNewContext(section('  function normalize(raw)','  function normalizeRequestList')+
    section('  async function saveUploadedRosters','  let pendingPhotos')+
    section('  function todayYmd()','  function rosterHasMonth(')+
    section('  function rosterDutySlotsForDate(','  function dutySlotOptions('),ctx);
  await ctx.saveUploadedRosters([photo],true);
  await ctx.saveUploadedRosters([photo],true);
  assert.equal(writes,1);assert.equal(ctx.images.length,1);
  assert.equal(ctx.images[0].imageOnly,true);assert.equal(ctx.images[0].table,null);
  assert.equal(ctx.rosterDates().length,0);assert.equal(ctx.rosterDutySlotsForDate('2026-12-28').length,0);
});

test('temporary one-grade table is accepted while a normal one-grade table remains invalid',()=>{
  const temp={year:2027,month:8,grades:[1],activityDays:[],rows:[[5,'木','山田','佐藤']],temporary:true,slots:{5:'午前'}};
  const normal={...temp,temporary:false};
  assert.equal(policy.validTable(temp),true);
  assert.equal(policy.validTable(normal),false);
  const start=site.indexOf('      const valid = images.every(item => {'),end=site.indexOf('      if (!valid) {',start);
  assert(start>=0&&end>start);
  const block=site.slice(start,end);
  for(const [table,expected] of [[structuredClone(temp),true],[structuredClone(normal),false]]){
    const context={images:[{name:'test.png',data:'data:image/png;base64,AA==',table}]};
    vm.runInNewContext(block+'\nthis.accepted=valid;',context);
    assert.equal(context.accepted,expected);
  }
});

test('normal monthly replacement explicitly ignores temporary same-month rosters',()=>{
  assert.match(roster,/sameIndex=images\.findIndex\(function\(item\)\{return item\.table&&item\.table\.temporary!==true/);
  assert.match(roster,/window\.confirmTemporaryDutyRosters=confirmTemporaryDutyRosters/);
  assert.match(roster,/item\.table&&item\.table\.temporary!==true&&item\.table\.year===table\.year/);
});

test('temporary duty date input uses a normal label instead of an overlaid iPhone placeholder',()=>{
  assert.match(auto,/tmp-field-label">日付/);
  assert.doesNotMatch(auto,/tmp-date-placeholder/);
  assert.match(board,/temporary-duty-ios-and-multigrade-fix/);
  assert.match(board,/\.tmp-date\{[\s\S]*?height:52px!important/);
  assert.match(board,/line-height:normal!important/);
});

test('temporary duty supports multiple grades and two names per selected grade',()=>{
  assert.match(auto,/tmp-grade-options/);
  assert.match(auto,/type="checkbox" value="3"/);
  assert.match(auto,/type="checkbox" value="2" checked/);
  assert.match(auto,/type="checkbox" value="1" checked/);
  assert.match(auto,/querySelectorAll\('\.tmp-grade-option input:checked'\)/);
  assert.match(auto,/namesByGrade/);
  assert.match(auto,/grades:group\.grades\.map\(Number\)/);
  assert.match(auto,/group\.grades\.forEach/);
  assert.match(board,/board-duty-auto-test\.js\?v=[a-zA-Z0-9-]+/);
});

test('split shifts appear in the change form with their grade and time, including dates across years',()=>{
  const data=readFileSync(new URL('../duty-roster-data.js',import.meta.url),'utf8');
  const table=(year,month,day)=>({year,month,grades:[1,2],temporary:true,splitShifts:true,activityDays:[],
    rows:[[day,'月','午前甲','—','午前乙','午後乙']]});
  const images=[{table:table(2026,12,28)},{table:table(2027,1,4)}];
  const context={window:{},images,changes:[],canViewRoster:()=>true};
  vm.runInNewContext(data,context);
  context.cleanName=context.window.DutyRosterData.cleanName;
  const section=(start,end)=>roster.slice(roster.indexOf('  function '+start+'('),roster.indexOf('  function '+end+'('));
  vm.runInNewContext(section('personOptionValue','parsePersonOption')+
    section('rosterNamesForDate','rosterReplacementCandidates')+section('rosterDutySlotsForDate','dutySlotOptions'),context);
  for(const date of ['2026-12-28','2027-01-04']){
    const people=JSON.parse(JSON.stringify(context.rosterNamesForDate(date)));
    assert.deepEqual(people.map(x=>[x.grade,x.shift,x.name]).sort(),[
      ['1','午前','午前甲'],['2','午前','午前乙'],['2','午後','午後乙']].sort());
  }
  context.changes.push({date:'2027-01-04',grade:'2',from:'午後乙',to:'交代乙'});
  assert(context.rosterNamesForDate('2027-01-04').some(p=>p.name==='交代乙'&&p.shift==='午後'));
  assert(!context.rosterNamesForDate('2026-12-28').some(p=>p.name==='交代乙'));
});

test('a split-shift date adds its grades without affecting other dates in the same month',()=>{
  const regular={table:{year:2027,month:1,grades:[3,2],rows:[[3,'日','a','b','c','d']]}};
  const shifts={table:{year:2027,month:1,temporary:true,splitShifts:true,grades:[1,2],rows:[[4,'月','a','—','b','c']]}};
  assert.deepEqual(policy.gradesForDate([regular,shifts],'2027-01-04').sort(),[1,2,3]);
  assert.deepEqual(policy.gradesForDate([regular,shifts],'2027-01-03'),[3,2]);
});

test('name review keeps ambiguous OCR out of the saved name until explicitly selected',()=>{
  const reader=readFileSync(new URL('../duty-image-reader.js',import.meta.url),'utf8');
  const helpers=reader.slice(reader.indexOf('  const vacant='),reader.indexOf('  function cellSample('));
  const context={};vm.runInNewContext(helpers,context);
  const resolve=context.resolveReadName,names=['青木明','青木亮','木村','髙嶋'];
  assert.equal(resolve('青木朋',null,names,92),'');
  assert.equal(resolve('青木朋',{text:'青木明',confidence:99},names,92),'');
  assert.equal(resolve('青木明',{text:'青木亮',confidence:95},names,95),'');
  assert.equal(resolve('青木明',{text:'青木明',confidence:95},names,95),'青木明');
  assert.equal(resolve('高嶋',null,names,90),'髙嶋');
  assert.equal(resolve('木材',{text:'木村',confidence:89},names,20),'木村');
  assert.equal(resolve('木材',{text:'木村',confidence:30},names,20),'');
  assert.equal(resolve('木村',null,[],100),'');
});

test('a shift sheet combines months, orders grades 2 then 1 under each shift and keeps vacancies empty',()=>{
  const source=readFileSync(new URL('../duty-shift-sheet.js',import.meta.url),'utf8');
  const context={window:{}};vm.runInNewContext(source,context);
  const jan={year:2027,month:1,grades:[1,2],rows:[[4,'月','甲','—','乙','丙']],sheetNote:'1/4 午後は空き'};
  const dec={year:2026,month:12,grades:[2,1],rows:[[28,'月','丁','戊','己','庚']]};
  const sheet=context.window.DutyShiftSheet.layout([jan,dec]);
  assert.deepEqual(Array.from(sheet.grades),[2,1]);
  assert.deepEqual(Array.from(sheet.rows,row=>[row.date,...Array.from(row.cells,c=>c.value)]),[
    ['2026/12/28','丁','己','戊','庚'],['2027/1/4','乙','甲','丙','']
  ]);
  assert.equal(sheet.note,jan.sheetNote);
  const separate={...jan,grades:[3],rows:[[4,'月','辛','壬']]};
  const merged=context.window.DutyShiftSheet.layout([jan,separate],(table,row,grade,name)=>
    name==='甲'?{value:'交代',changed:true,original:name}:{value:name});
  assert.equal(merged.rows.length,1);
  assert.deepEqual(Array.from(merged.rows[0].cells,c=>c.value),['辛','乙','交代','壬','丙','']);
  assert.equal(merged.rows[0].cells[2].changed,true);
});
