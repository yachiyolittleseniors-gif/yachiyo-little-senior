/* The saved rows are grade-major (AM, PM for each grade). The sheet is shift-major. */
(function(){
  function layout(tables, resolveName){
    const grades=Array.from(new Set(tables.flatMap(table=>table.grades))).sort((a,b)=>b-a);
    const days=new Map();
    for(const table of tables){
      for(const row of table.rows){
        const key=Date.UTC(table.year,table.month-1,row[0]);
        if(!days.has(key)){
          days.set(key,{date:[table.year,table.month,row[0]].join('/'),weekday:row[1],
            cells:Array.from({length:grades.length*2},()=>({value:''}))});
        }
        const day=days.get(key);
        table.grades.forEach((grade,index)=>{
          for(let shift=0;shift<2;shift++){
            const raw=row[2+index*2+shift];
            const cell=resolveName?resolveName(table,row,grade,raw):{value:raw};
            const vacant=/^[-ー―‐–—]*$/.test(String(cell.value||'').trim());
            day.cells[shift*grades.length+grades.indexOf(grade)]=vacant?{value:''}:cell;
          }
        });
      }
    }
    const rows=Array.from(days.keys()).sort((a,b)=>a-b).map(key=>days.get(key));
    return {grades,rows,note:String(tables[0].sheetNote||'')};
  }

  function original(sheet){
    const canvas=document.createElement('canvas');
    const ctx=canvas.getContext('2d');
    if(!ctx)throw new Error('臨時当番表の画像を作成できませんでした。');
    const width=1200,pad=16,tableWidth=width-2*pad,dateWidth=195,weekdayWidth=78;
    const nameWidth=(tableWidth-dateWidth-weekdayWidth)/(2*sheet.grades.length);
    const header=48,rowHeight=64,noteLine=32;
    const noteLines=[];
    ctx.font='500 23px sans-serif';
    if(sheet.note){
      for(const paragraph of sheet.note.split('\n')){
        let line='';
        for(const char of paragraph){
          if(line&&ctx.measureText(line+char).width>tableWidth-12){noteLines.push(line);line='';}
          line+=char;
        }
        noteLines.push(line);
      }
    }
    canvas.width=width;
    canvas.height=pad*2+header*2+rowHeight*sheet.rows.length+(noteLines.length?pad+noteLine*noteLines.length:0);
    ctx.fillStyle='#fff';
    ctx.fillRect(0,0,width,canvas.height);
    ctx.textAlign='center';
    ctx.textBaseline='middle';
    function cell(x,y,w,h,text,isHeading){
      ctx.fillStyle=isHeading?'#00ad50':'#fff';
      ctx.fillRect(x,y,w,h);
      ctx.lineWidth=1.5;ctx.strokeStyle='#242424';ctx.strokeRect(x,y,w,h);
      ctx.fillStyle='#17202b';ctx.font=(isHeading?'700':'500')+' 24px sans-serif';
      ctx.fillText(text,x+w/2,y+h/2,w-8);
    }
    cell(pad,pad,dateWidth,2*header,'日付',true);
    cell(pad+dateWidth,pad,weekdayWidth,2*header,'曜日',true);
    const start=pad+dateWidth+weekdayWidth,shiftWidth=sheet.grades.length*nameWidth;
    ['午前','午後'].forEach((shift,index)=>{
      const x=start+index*shiftWidth;
      cell(x,pad,shiftWidth,header,shift,true);
      sheet.grades.forEach((grade,i)=>cell(x+i*nameWidth,pad+header,nameWidth,header,grade+'年',true));
    });
    sheet.rows.forEach((row,i)=>{
      const y=pad+2*header+i*rowHeight;
      cell(pad,y,dateWidth,rowHeight,row.date,false);
      cell(pad+dateWidth,y,weekdayWidth,rowHeight,row.weekday,false);
      row.cells.forEach((value,i)=>cell(start+i*nameWidth,y,nameWidth,rowHeight,value.value,false));
    });
    ctx.fillStyle='#17202b';ctx.font='500 23px sans-serif';ctx.textAlign='left';
    const noteY=pad*2+2*header+rowHeight*sheet.rows.length;
    noteLines.forEach((line,i)=>ctx.fillText(line,pad+4,noteY+(i+.5)*noteLine));
    return canvas.toDataURL('image/png');
  }
  window.DutyShiftSheet={layout,original};
})();
