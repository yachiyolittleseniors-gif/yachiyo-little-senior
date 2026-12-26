(function(){
  'use strict';

  let library;
  function loadOCR(){
    if(window.Tesseract)return Promise.resolve(window.Tesseract);
    if(!library)library=new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      const failed=()=>{clearTimeout(timer);script.remove();library=null;reject(new Error('読み取り機能を取得できませんでした。'));};
      const timer=setTimeout(failed,15000);
      script.src='https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist/tesseract.min.js';
      script.onload=()=>{clearTimeout(timer);resolve(window.Tesseract);};
      script.onerror=failed;
      document.head.append(script);
    });
    return library;
  }

  function dateValue(text,year,month){
    const value=String(text).normalize('NFKC').replace(/\s/g,'');
    const full=value.match(/^(20\d{2})[年/.\-](\d{1,2})[月/.\-](\d{1,2})日?$/);
    const short=value.match(/^(\d{1,2})[月/.\-](\d{1,2})日?$/);
    const day=value.match(/^(\d{1,2})日?$/);
    const parts=full?full.slice(1):short&&year?[year,...short.slice(1)]:day&&year&&month?[year,month,day[1]]:null;
    if(!parts)return '';
    const iso=parts.map((n,i)=>String(Number(n)).padStart(i?2:4,'0')).join('-');
    return window.DutyGradePolicy.dateParts(iso)?iso:'';
  }

  // Identify ruled cells before OCR so a blank cell never shifts the names after it.
  function findRules(length,score){
    const runs=[];
    for(let i=0;i<length;i++){
      if(!score(i))continue;
      const last=runs[runs.length-1];
      if(last&&i<=last.end+2)last.end=i;
      else runs.push({start:i,end:i});
    }
    return runs;
  }
  function gridSheet(image){
    const scale=Math.min(1,1600/Math.max(image.naturalWidth,image.naturalHeight));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));
    canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
    const {width:w,height:h}=canvas,ctx=canvas.getContext('2d',{willReadFrequently:true});
    if(!ctx)return null;
    ctx.fillStyle='#fff';ctx.fillRect(0,0,w,h);ctx.drawImage(image,0,0,w,h);
    const pixels=ctx.getImageData(0,0,w,h).data;
    function dark(x,y){
      const i=4*(y*w+x);
      return Math.max(pixels[i],pixels[i+1],pixels[i+2])<224;
    }
    const horizontal=findRules(h,y=>{
      let count=0;
      for(let x=0;x<w;x+=2)if(dark(x,y))count++;
      return count>w*.32;
    });
    if(horizontal.length<2||horizontal.length>70)return null;
    const top=horizontal[0].end+1,bottom=horizontal[horizontal.length-1].start-1;
    if(bottom<=top+8)return null;
    const vertical=findRules(w,x=>{
      let count=0;
      for(let y=top;y<=bottom;y+=2)if(dark(x,y))count++;
      return count>(bottom-top+1)*.40;
    });
    // Date, weekday, then two duty columns for each grade.
    // A photographed or screenshotted page can add its own thin outline.
    if(vertical.length>2&&vertical[1].start-vertical[0].end<w*.035)vertical.shift();
    if(vertical.length>2&&vertical.at(-1).start-vertical.at(-2).end<w*.035)vertical.pop();
    if(![5,7,9].includes(vertical.length))return null;
    const bands=horizontal.slice(1).map((line,i)=>[horizontal[i].end+1,line.start-1]).filter(([a,b])=>b-a>=6);
    if(!bands.length||bands.length>65)return null;
    const header=horizontal.find(run=>run.end-run.start>=12&&run.end<=bands[0][0]);
    if(header)bands.unshift([Math.round((header.start+header.end)/2)+1,header.end-1]);
    const columns=vertical.slice(1).map((line,i)=>[vertical[i].end+1,line.start-1]);
    if(columns.some(([a,b])=>b-a<7))return null;
    // Include weekday for distinguishing data rows from an uncoloured header.
    const cellWidth=210,cellHeight=64,sheet=document.createElement('canvas');
    sheet.width=columns.length*cellWidth;sheet.height=bands.length*cellHeight;
    const out=sheet.getContext('2d');out.imageSmoothingQuality='high';out.fillStyle='#fff';out.fillRect(0,0,sheet.width,sheet.height);
    bands.forEach(([y,b],r)=>columns.forEach(([x,a],c)=>{
      const sw=a-x+1,sh=b-y+1,k=Math.min((cellWidth-14)/sw,(cellHeight-8)/sh);
      out.drawImage(image,x/scale,y/scale,sw/scale,sh/scale,c*cellWidth+(cellWidth-sw*k)/2,r*cellHeight+(cellHeight-sh*k)/2,sw*k,sh*k);
    }));
    return {samples:new Map(),sheet,cellWidth,cellHeight,rows:bands.length,cols:columns.length,header:!!header,image,scale,bands,columns};
  }
  function decodeGrid(grid,blocks){
    const cells=Array.from({length:grid.rows},()=>Array(grid.cols).fill(''));
    grid.confidence=cells.map(row=>row.map(()=>100));
    for(const block of blocks||[])for(const para of block.paragraphs||[])for(const line of para.lines||[])for(const word of line.words||[]){
      const box=word.bbox;
      const r=Math.floor((box.y0+box.y1)/(2*grid.cellHeight)),c=Math.floor((box.x0+box.x1)/(2*grid.cellWidth));
      if(cells[r]&&c>=0&&c<grid.cols){
        cells[r][c]+=word.text;
        if(Number.isFinite(word.confidence))grid.confidence[r][c]=Math.min(grid.confidence[r][c],word.confidence);
      }
    }
    return cells;
  }
  function textRows(text){
    // Without grid coordinates only copy names when every column is identifiable.
    const lines=text.normalize('NFKC').split('\n');
    const rows=[];
    for(const line of lines){
      const m=line.match(/^\s*((?:20\d{2}\s*[年/.\-]\s*)?(?:\d{1,2}\s*[月/.\-]\s*)?\d{1,2}日?)\s*[|(（]?\s*([日月火水木金土])\s*[)）|]?\s*(.*)$/);
      if(m)rows.push([m[1],m[2],...m[3].trim().split(/[|｜\t]|\s{2,}/).map(n=>n.trim())]);
    }
    return rows;
  }
  const gradesOf=count=>count===1?[1]:count===3?[1,2,3]:[1,2];
  const vacant=value=>!value||/^[-ー―‐–—－]+$/.test(value.trim());

  function nameKey(value){
    return String(value||'').normalize('NFKC').replace(/[()\s]/g,'');
  }
  function spellingKey(value){
    return nameKey(value).replace(/[齋齊斎]/g,'斉').replace(/髙/g,'高').replace(/﨑/g,'崎').replace(/濱/g,'浜');
  }
  function knownName(raw,names){
    if(vacant(raw))return '';
    const exact=names.filter(name=>nameKey(name)===nameKey(raw));
    if(exact.length)return exact.length===1?exact[0]:'';
    const variants=names.filter(name=>spellingKey(name)===spellingKey(raw));
    return variants.length===1?variants[0]:'';
  }
  function sharedPrefix(raw,names){
    const prefix=spellingKey(raw).slice(0,2);
    return prefix.length===2&&names.filter(n=>spellingKey(n).startsWith(prefix)).length>1;
  }
  function resolveReadName(raw,retry,known,confidence){
    const first=knownName(raw,known),again=retry?.text||'',second=knownName(again,known);
    if(first&&first===second)return first;
    if(sharedPrefix(raw,known)||sharedPrefix(again,known))return '';
    if(first&&!second&&confidence>=60)return first;
    const sharesCharacter=Array.from(spellingKey(raw)).some(c=>spellingKey(second).includes(c));
    if(!first&&second&&sharesCharacter&&retry.confidence>=80)return second;
    return '';
  }
  function suggestionScore(raw,name){
    const a=spellingKey(raw),b=spellingKey(name);
    if(!a||!b)return 0;
    let prefix=0;
    while(prefix<a.length&&prefix<b.length&&a[prefix]===b[prefix])prefix++;
    return prefix*4+Array.from(new Set(a)).filter(c=>b.includes(c)).length;
  }
  function cellSample(grid,r,c){
    const [left,right]=grid.columns[c],[top,bottom]=grid.bands[r];
    const inset=Math.min(2,(bottom-top)*.08),w=right-left+1-2*inset,h=bottom-top+1-2*inset;
    const canvas=document.createElement('canvas');
    canvas.width=240;canvas.height=Math.max(8,Math.min(200,Math.round(240*h/w)));
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(grid.image,(left+inset)/grid.scale,(top+inset)/grid.scale,w/grid.scale,h/grid.scale,0,0,canvas.width,canvas.height);
    const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data;
    let x0=canvas.width,y0=canvas.height,x1=-1,y1=-1,count=0;
    for(let y=2;y<canvas.height-2;y++)for(let x=2;x<canvas.width-2;x++){
      const i=4*(y*canvas.width+x);
      if((pixels[i]*.299+pixels[i+1]*.587+pixels[i+2]*.114)>150)continue;
      count++;x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);
    }
    if(count<6||x1-x0<2)return null;
    const cw=x1-x0+1,ch=y1-y0+1,ratio=Math.min(48/ch,280/cw);
    const clip=document.createElement('canvas');clip.width=Math.ceil(cw*ratio)+16;clip.height=Math.ceil(ch*ratio)+16;
    const out=clip.getContext('2d');out.fillStyle='#fff';out.fillRect(0,0,clip.width,clip.height);
    out.drawImage(canvas,x0,y0,cw,ch,8,8,cw*ratio,ch*ratio);
    return clip;
  }

  function getSample(grid,r,c){
    const key=r+','+c;
    if(!grid.samples.has(key))grid.samples.set(key,cellSample(grid,r,c));
    return grid.samples.get(key);
  }
  // A second, batched pass uses only the printed characters at a larger
  // scale. Keep alternatives separate until the reviewer chooses the grades.
  async function rereadNames(worker,grid,cells,names,isReading){
    const wanted=[];
    if(!names.length)return new Map();
    for(let r=grid.header?1:0;r<cells.length;r++)for(let c=2;c<grid.cols;c++){
      if(knownName(cells[r][c],names)&&grid.confidence[r][c]>=60&&!sharedPrefix(cells[r][c],names))continue;
      const clip=getSample(grid,r,c);
      if(clip)wanted.push({r,c,clip});
    }
    const result=new Map();
    for(let offset=0;offset<wanted.length&&isReading();offset+=24){
      const group=wanted.slice(offset,offset+24),width=320,height=76;
      const sheet=document.createElement('canvas');sheet.width=width;sheet.height=group.length*height;
      const ctx=sheet.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,sheet.width,sheet.height);
      group.forEach(({clip},i)=>ctx.drawImage(clip,(width-clip.width)/2,i*height+(height-clip.height)/2));
      await worker.setParameters({tessedit_pageseg_mode:'6',tessedit_char_whitelist:''});
      if(!isReading())break;
      const {data}=await worker.recognize(sheet,{},{blocks:true,text:true});
      const pass={rows:group.length,cols:1,cellWidth:width,cellHeight:height};
      const words=decodeGrid(pass,data.blocks);
      group.forEach(({r,c},i)=>{
        if(words[i][0])result.set(r+','+c,{text:words[i][0],confidence:pass.confidence[i][0]});
      });
    }
    return result;
  }

  window.readDutyImage=function(source,{families=[],onStage=()=>{},actionLabel='この内容で登録',filename='当番表',monthlyOnly=false}={}){
    const getFamilies=()=>((typeof families==='function'?families():families)||[]);
    const host=document.getElementById('dutyImageReview');
    host.hidden=false;host.replaceChildren();
    function element(tag,text,parent=host){
      const node=document.createElement(tag);
      if(text)node.textContent=text;
      parent.append(node);return node;
    }
    function button(text,fn,parent=host){
      const node=element('button',text,parent);node.type='button';node.onclick=fn;return node;
    }
    const image=element('img');image.alt=filename+'の原本';image.src=source;image.style.width='100%';
    const status=element('p','画像を読み取っています…');status.setAttribute('role','status');
    let phase='reading',worker,timer,resolveReview,partial=null;
    const completion=new Promise(resolve=>{resolveReview=resolve;});
    const edit=button('待たずに入力する',()=>review(partial,'原本を見ながら日付と担当者を確認してください。'));
    const cancel=button('キャンセル',()=>finish(null));
    function stop(){
      clearTimeout(timer);
      if(worker){worker.terminate().catch(()=>{});worker=null;}
    }
    function finish(value){
      phase='done';stop();host.hidden=true;host.replaceChildren();resolveReview(value);
    }
    function review(result,message){
      if(phase!=='reading')return;
      phase='review';stop();edit.remove();cancel.remove();
      onStage('内容を確認してください');status.textContent=message;
      const data=result?.data||{},text=(data.text||'').normalize('NFKC');
      const headerYear=text.match(/(20\d{2})\s*年/),headerMonth=text.match(/(?:年|^|\s)(1[0-2]|0?[1-9])\s*月/);
      const grid=result?.grid;
      const cells=result?.cells||(grid?decodeGrid(grid,data.blocks):textRows(text));
      const count=grid?(grid.cols-2)/2:2;
      const gradeHeaders=cells.find(row=>row.slice(2).some(value=>/[123]\s*年/.test(value.normalize('NFKC'))));
      const detected=gradeHeaders?.slice(2).map(v=>Number(v.normalize('NFKC').match(/([123])\s*年/)?.[1]));
      const unique=detected?[...new Set(detected.filter(Boolean))]:[];
      if(monthlyOnly&&count>1&&unique.length===count&&detected?.length===2*count&&
         detected.every((grade,index)=>grade===unique[index%count])){
        finish(null);
        alert('午前・午後の臨時表です。「臨時当番表の掲載」から画像を掲載してください。');
        return;
      }
      let active=unique.length===count?unique:gradesOf(count);
      const settings=element('details'),summary=element('summary','',settings);
      const layoutLabel=element('label','表の形式',settings),layout=element('select','',layoutLabel);
      if(!monthlyOnly)layout.add(new Option('臨時表（午前・午後）','shifts'));
      layoutLabel.hidden=monthlyOnly;
      layout.add(new Option('通常の月間表（学年別）','monthly'));
      const monthly=detected?.every((g,i)=>g&&g===detected[i-i%2])&&count>1;
      layout.value=monthlyOnly||monthly||(!grid&&headerMonth&&!text.includes('午後'))?'monthly':'shifts';
      if(layout.value==='monthly'&&!unique.length)active=count===3?[3,2,1]:count===2?[2,1]:[1];
      const gradeLabel=element('label','原本の左から順に学年を選択',settings);
      const gradeSelect=element('select','',gradeLabel);
      for(const g of [[1,2],[2,1],[2,3],[3,2],[1,3],[3,1],[1,2,3],[3,2,1],[2,1,3],[1,3,2],[2,3,1],[3,1,2],[1],[2],[3]]){
        gradeSelect.add(new Option(g.map(n=>n+'年').join(' → '),g.join(',')));
      }
      gradeSelect.value=active.join(',');
      const familyOptions=new Map();
      const currentFamilies=getFamilies();
      if(!currentFamilies.length)status.textContent+=' 名簿を取得できなかったため、担当者は原本を見て手入力してください。';
      for(const g of [1,2,3]){
        const names=(currentFamilies||[]).filter(p=>Number(p.grade)===g&&p.name).map(p=>p.name);
        familyOptions.set(g,Array.from(new Set(names)));
      }
      const rowsHost=element('div');rowsHost.className='duty-read-rows';
      const rows=[];
      function slots(){
        return layout.value==='shifts'
          ?['午前','午後'].flatMap((title,shift)=>active.map(grade=>({grade,shift,title})))
          :active.flatMap(grade=>['①','②'].map((title,shift)=>({grade,shift,title})));
      }
      const checkCount=element('p');checkCount.setAttribute('role','status');
      function refreshCount(){
        const remaining=rows.flatMap(row=>row.fields).filter(f=>!f.picker.value||(f.picker.value==='manual'&&!f.input.value.trim())).length;
        checkCount.hidden=!remaining;
        checkCount.textContent=remaining?'要確認 '+remaining+'枠。原本を見て担当者を選んでください。':'';
      }
      function paint(row){
        const earlier=row.fields;
        row.fields=[];row.names.replaceChildren();
        slots().forEach(({grade,title},i)=>{
          const group=element('div','',row.names),label=element('label','',group);
          const caption=layout.value==='shifts'?title+'・'+grade+'年':grade+'年 '+title;
          element('span',caption,label);
          const picker=element('select','',label);picker.className='duty-read-control';
          picker.setAttribute('aria-label',caption+'の担当者');
          const known=familyOptions.get(grade),raw=row.values[i]||'';
          const retry=result?.retryNames?.get(row.sourceIndex+','+(i+2)),again=retry?.text||'';
          const score=name=>Math.max(suggestionScore(raw,name),suggestionScore(again,name));
          const ranked=known.slice().sort((a,b)=>score(b)-score(a));
          picker.add(new Option('要確認',''));picker.add(new Option('担当なし','none'));
          const candidates=element('optgroup','',picker);candidates.label='読み取りに近い名前';
          const others=element('optgroup','',picker);others.label=grade+'年の名簿';
          for(const name of ranked){
            const dest=score(name)>=4?candidates:others;
            dest.append(new Option(name,'name:'+name));
          }
          picker.add(new Option('手入力…','manual'));
          const input=element('input','',group);input.type='text';input.maxLength=60;
          input.setAttribute('aria-label',caption+'の名前を手入力');input.placeholder='原本の名前';input.className='duty-read-control';
          const sample=row.samples[i];
          const original=element('div','',group);original.className='duty-read-original';
          if(sample){element('small','原本',original);sample.setAttribute('aria-label',caption+'の原本');original.append(sample);}
          const confidence=grid?.confidence?.[row.sourceIndex]?.[i+2]??100;
          const matched=resolveReadName(raw,retry,known,confidence);
          const prior=earlier[i];
          // Keep deliberate corrections when the form is repainted. Recheck a
          // selected family against its new grade if the column mapping changed.
          let initial=matched?'name:'+matched:'';
          if(!matched&&vacant(raw)&&!row.missingColumns&&!sample)initial='none';
          if(prior?.edited){
            const choice=prior.picker.value;
            if(choice==='none'||choice==='manual'&&prior.grade===grade||choice.startsWith('name:')&&known.includes(choice.slice(5)))initial=choice;
          }
          picker.value=initial;
          if(initial==='manual'&&prior)input.value=prior.input.value;
          const field={picker,input,grade,edited:!!prior?.edited&&initial===prior.picker.value};
          row.fields.push(field);
          function sync(){
            input.hidden=picker.value!=='manual';
            original.hidden=!sample||!!matched&&picker.value!=='manual';
            group.classList.toggle('needs-review',!picker.value);
          }
          picker.onchange=()=>{field.edited=true;sync();refreshCount();if(picker.value==='manual')input.focus();};
          input.oninput=()=>{field.edited=true;refreshCount();};
          sync();
        });
        row.yellowLabel.hidden=layout.value==='shifts';
      }
      function update(){
        active=gradeSelect.value.split(',').map(Number);
        summary.textContent=(layout.value==='shifts'?'午前・午後':'月間表')+' ／ '+active.map(g=>g+'年').join('・')+'（変更）';
        rows.forEach(paint);refreshCount();
      }
      gradeSelect.onchange=layout.onchange=update;update();
      function addRow(date='',values=[],r=null,missingColumns=false){
        const card=element('fieldset','',rowsHost);element('legend','当番日',card);
        const dateInput=element('input','',card);dateInput.type='date';dateInput.value=date;dateInput.setAttribute('aria-label','当番日');
        const names=element('div','',card);names.className='duty-read-names';
        const yellowLabel=element('label','里山活動日',card),yellow=element('input','',yellowLabel);yellow.type='checkbox';
        const samples=r===null||!grid?[]:grid.columns.slice(2).map((_,i)=>getSample(grid,r,i+2));
        const row={card,dateInput,names,yellowLabel,yellow,values,fields:[],samples,sourceIndex:r,missingColumns};rows.push(row);paint(row);refreshCount();
        button('この日を削除',()=>{rows.splice(rows.indexOf(row),1);card.remove();refreshCount();},card);
        return row;
      }
      for(const [i,cellsRow] of cells.entries()){
        const date=dateValue(cellsRow[0],headerYear?.[1],headerMonth?.[1]);
        const weekday=/^[（(]?[月火水木金土日][)）]?$/.test(cellsRow[1]?.trim());
        if((grid?.header&&i===0)||cellsRow===gradeHeaders||(!grid&&!date&&!weekday))continue;
        const aligned=cellsRow.length===2+active.length*2;
        addRow(date,aligned?cellsRow.slice(2):[],i,!aligned);
      }
      if(!rows.length)addRow();
      button('＋ 日付を追加',()=>addRow());
      const error=element('p');error.setAttribute('role','alert');
      const save=button(actionLabel,()=>{
        try{
          if(!rows.length)throw new Error('当番日を1日以上追加してください。');
          const groups=new Map(),seen=new Set(),order=slots(),shifts=layout.value==='shifts';
          for(const row of rows){
            const iso=row.dateInput.value,parts=window.DutyGradePolicy.dateParts(iso);
            if(!parts){row.dateInput.focus();throw new Error('当番日を確認してください。');}
            if(seen.has(iso))throw new Error(iso+' が重複しています。');
            seen.add(iso);
            let table=groups.get(parts.key);
            if(!table){
              table={year:parts.year,month:parts.month,grades:active.slice(),activityDays:[],rows:[]};
              if(shifts){table.temporary=true;table.splitShifts=true;}
              groups.set(parts.key,table);
            }
            const values=row.fields.map(({picker,input})=>{
              if(!picker.value){picker.focus();throw new Error('要確認の枠で担当者か「担当なし」を選んでください。');}
              if(picker.value==='none')return '';
              if(picker.value==='manual'){
                if(vacant(input.value.trim())){input.focus();throw new Error('原本の名前を入力してください。');}
                return input.value.trim();
              }
              return picker.value.slice(5);
            });
            if(values.every(vacant))throw new Error(iso+' の担当者を1名以上入力してください。');
            const names=active.flatMap(grade=>order.flatMap((slot,i)=>slot.grade===grade?[vacant(values[i])?'—':values[i]]:[]));
            table.rows.push([parts.day,'日月火水木金土'[new Date(iso+'T00:00:00Z').getUTCDay()],...names]);
            if(!shifts&&row.yellow.checked)table.activityDays.push(parts.day);
          }
          for(const table of groups.values()){
            table.rows.sort((a,b)=>a[0]-b[0]);
            if(!window.DutyGradePolicy.validTable(table))throw new Error('日付と対象学年を確認してください。通常の月間表は2学年以上が対象です。');
          }
          finish(Array.from(groups.values()));
        }catch(e){error.textContent=e.message;}
      });
      save.className='duty-read-confirm';host.append(cancel);
    }
    timer=setTimeout(()=>review(partial,'読み取りに時間がかかっています。日付と担当者を入力して登録できます。'),35000);
    (async()=>{
      const engine=await loadOCR();
      if(phase!=='reading')return;
      const next=await engine.createWorker('jpn',1,{
        workerPath:'https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist/worker.min.js',
        corePath:'https://cdn.jsdelivr.net/npm/tesseract.js-core@6.0.0',
        langPath:'https://cdn.jsdelivr.net/npm/@tesseract.js-data/jpn@1.0.0/4.0.0_best_int',
        errorHandler:()=>review(partial,'画像を読み取れませんでした。日付と担当者を入力できます。'),
        logger:m=>{if(phase==='reading'&&m.status==='recognizing text')status.textContent='読み取り中 '+Math.round(m.progress*100)+'%';}
      });
      if(phase!=='reading'){await next.terminate();return;}
      worker=next;
      await image.decode();
      const grid=gridSheet(image);
      if(phase!=='reading')return;
      await worker.setParameters({preserve_interword_spaces:'1',tessedit_pageseg_mode:grid?'6':'3'});
      if(phase!=='reading')return;
      let {data}=await worker.recognize(grid?grid.sheet:source,{},{blocks:!!grid,text:true});
      if(phase!=='reading')return;
      partial={grid,data};
      if(grid){
        const cells=decodeGrid(grid,data.blocks);
        partial.cells=cells;
        if(!cells.some(row=>dateValue(row[0]))){
          const original=await worker.recognize(source,{},{text:true});
          if(phase!=='reading')return;
          data={...data,text:original.data.text};partial.data=data;
        }
        const heading=data.text.normalize('NFKC');
        const year=heading.match(/(20\d{2})\s*年/)?.[1],month=heading.match(/(?:年|^|\s)(1[0-2]|0?[1-9])\s*月/)?.[1];
        const missing=cells.map((row,i)=>i).filter(i=>!(grid.header&&i===0)&&!dateValue(cells[i][0],year,month));
        if(missing.length){
          await worker.setParameters({tessedit_pageseg_mode:'7',tessedit_char_whitelist:'0123456789/-.年月日'});
          for(const i of missing.slice(0,8)){
            if(phase!=='reading')return;
            const rectangle={left:0,top:i*grid.cellHeight,width:grid.cellWidth,height:grid.cellHeight};
            const retry=await worker.recognize(grid.sheet,{rectangle},{text:true});
            let date=dateValue(retry.data.text,year,month);
            if(!date&&phase==='reading'){
              const clip=getSample(grid,i,0);
              if(clip)date=dateValue((await worker.recognize(clip,{},{text:true})).data.text,year,month);
            }
            if(date)cells[i][0]=date;
          }
        }
        if(phase!=='reading')return;
        status.textContent='担当者を名簿と照合しています…';
        partial.retryNames=await rereadNames(worker,grid,cells,Array.from(new Set(getFamilies().map(f=>f.name))),()=>phase==='reading');
      }
      review(partial,'日付と担当者を確認してください。名前をタップすると変更できます。');
    })().catch(()=>review(partial,'画像を読み取れませんでした。日付と担当者を入力できます。'));
    return completion;
  };
})();
