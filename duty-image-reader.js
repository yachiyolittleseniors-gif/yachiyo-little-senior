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
    const out=sheet.getContext('2d');out.fillStyle='#fff';out.fillRect(0,0,sheet.width,sheet.height);
    bands.forEach(([y,b],r)=>columns.forEach(([x,a],c)=>{
      const sw=a-x+1,sh=b-y+1,k=Math.min((cellWidth-14)/sw,(cellHeight-8)/sh);
      out.drawImage(image,x/scale,y/scale,sw/scale,sh/scale,c*cellWidth+(cellWidth-sw*k)/2,r*cellHeight+(cellHeight-sh*k)/2,sw*k,sh*k);
    }));
    return {sheet,cellWidth,cellHeight,rows:bands.length,cols:columns.length,header:!!header};
  }
  function decodeGrid(grid,blocks){
    const cells=Array.from({length:grid.rows},()=>Array(grid.cols).fill(''));
    for(const block of blocks||[])for(const para of block.paragraphs||[])for(const line of para.lines||[])for(const word of line.words||[]){
      const box=word.bbox;
      const r=Math.floor((box.y0+box.y1)/(2*grid.cellHeight)),c=Math.floor((box.x0+box.x1)/(2*grid.cellWidth));
      if(cells[r]&&c>=0&&c<grid.cols)cells[r][c]+=word.text;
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

  window.readDutyImage=function(source,{families=[],onStage=()=>{},actionLabel='この内容で登録',filename='当番表'}={}){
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
      let active=unique.length===count?unique:gradesOf(count);
      const settings=element('details'),summary=element('summary','',settings);
      const layoutLabel=element('label','表の形式',settings),layout=element('select','',layoutLabel);
      layout.add(new Option('臨時表（午前・午後）','shifts'));
      layout.add(new Option('通常の月間表（学年別）','monthly'));
      const monthly=detected?.every((g,i)=>g&&g===detected[i-i%2])&&count>1;
      layout.value=monthly||(!grid&&headerMonth&&!text.includes('午後'))?'monthly':'shifts';
      if(layout.value==='monthly'&&!unique.length)active=count===3?[3,2,1]:count===2?[2,1]:[1];
      const gradeLabel=element('label','原本の左から順に学年を選択',settings);
      const gradeSelect=element('select','',gradeLabel);
      for(const g of [[1,2],[2,1],[2,3],[3,2],[1,3],[3,1],[1,2,3],[3,2,1],[2,1,3],[1,3,2],[2,3,1],[3,1,2],[1],[2],[3]]){
        gradeSelect.add(new Option(g.map(n=>n+'年').join(' → '),g.join(',')));
      }
      gradeSelect.value=active.join(',');
      const catalog=new Map(),familyOptions=new Map();
      for(const g of [1,2,3]){
        const list=element('datalist');list.id='duty-review-families-'+g;catalog.set(g,list.id);
        const names=(families||[]).filter(p=>Number(p.grade)===g).map(p=>p.name);
        familyOptions.set(g,names);
        for(const name of names)list.append(new Option(name,name));
      }
      const rowsHost=element('div');rowsHost.className='duty-read-rows';
      const rows=[];
      function slots(){
        return layout.value==='shifts'
          ?['午前','午後'].flatMap((title,shift)=>active.map(grade=>({grade,shift,title})))
          :active.flatMap(grade=>['①','②'].map((title,shift)=>({grade,shift,title})));
      }
      function paint(row){
        const previous=Array.from(row.names.querySelectorAll('input'),input=>input.value);
        row.names.replaceChildren();
        slots().forEach(({grade,title},i)=>{
          const label=element('label',layout.value==='shifts'?title+'・'+grade+'年':grade+'年 '+title,row.names);
          const input=element('input','',label);input.type='text';input.maxLength=60;
          input.setAttribute('list',catalog.get(grade));input.placeholder='担当なし';input.value=previous[i]||'';
          const known=familyOptions.get(grade);
          if(!known.length)return;
          const picker=element('select','',label);
          picker.setAttribute('aria-label',grade+'年の名簿から訂正');
          picker.add(new Option('名簿から訂正',''));
          for(const name of known)picker.add(new Option(name,name));
          function mark(){
            const key=v=>v.normalize('NFKC').replace(/[()\s]/g,'');
            picker.hidden=vacant(input.value)||known.some(n=>key(n)===key(input.value));
            label.classList.toggle('needs-review',!picker.hidden);
          }
          picker.onchange=()=>{if(picker.value){input.value=picker.value;picker.value='';mark();}};
          input.oninput=mark;mark();
        });
        row.yellowLabel.hidden=layout.value==='shifts';
      }
      function update(){
        active=gradeSelect.value.split(',').map(Number);
        summary.textContent=(layout.value==='shifts'?'午前・午後':'月間表')+' ／ '+active.map(g=>g+'年').join('・')+'（変更）';
        rows.forEach(paint);
      }
      gradeSelect.onchange=layout.onchange=update;update();
      function addRow(date='',values=[]){
        const card=element('fieldset','',rowsHost);element('legend','当番日',card);
        const dateInput=element('input','',card);dateInput.type='date';dateInput.value=date;dateInput.setAttribute('aria-label','当番日');
        const names=element('div','',card);names.className='duty-read-names';
        const yellowLabel=element('label','里山活動日',card),yellow=element('input','',yellowLabel);yellow.type='checkbox';
        const row={card,dateInput,names,yellowLabel,yellow};rows.push(row);paint(row);
        Array.from(names.querySelectorAll('input')).forEach((input,i)=>{input.value=vacant(values[i])?'':values[i].trim();input.oninput?.();});
        button('この日を削除',()=>{rows.splice(rows.indexOf(row),1);card.remove();},card);
        return row;
      }
      for(const [i,cellsRow] of cells.entries()){
        const date=dateValue(cellsRow[0],headerYear?.[1],headerMonth?.[1]);
        const weekday=/^[（(]?[月火水木金土日][)）]?$/.test(cellsRow[1]?.trim());
        if((grid?.header&&i===0)||cellsRow===gradeHeaders||(!grid&&!date&&!weekday))continue;
        addRow(date,cellsRow.length===2+active.length*2?cellsRow.slice(2):[]);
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
            const values=Array.from(row.names.querySelectorAll('input'),input=>input.value.trim());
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
            const date=dateValue(retry.data.text,year,month);
            if(date)cells[i][0]=date;
          }
        }
      }
      review(partial,'原本と照合し、違う欄だけ直してください。担当者が空欄の枠は「担当なし」で登録します。');
    })().catch(()=>review(partial,'画像を読み取れませんでした。日付と担当者を入力できます。'));
    return completion;
  };
})();
