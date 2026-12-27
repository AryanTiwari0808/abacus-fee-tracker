const fs=require('fs'),vm=require('vm'),path=require('path'),crypto=require('crypto');
const col=a=>[...a].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0);
function world(){const sheets={},props={},cache={};
 const mk=name=>{const d=[];const cell=(r,c)=>(d[r-1]&&d[r-1][c-1]!==undefined)?d[r-1][c-1]:'';
  const last=()=>{let n=d.length;while(n&&!(d[n-1]||[]).some(x=>x!==''&&x!=null))n--;return n};
  const width=()=>Math.max(1,...d.map(r=>(r||[]).length));
  const sh={getName:()=>name,getLastRow:last,getLastColumn:width,getMaxRows:()=>1000,getMaxColumns:()=>26,setFrozenRows(){},
   appendRow(r){d[last()]=r.map(x=>x==null?'':x)},deleteRows(r,n){d.splice(r-1,n)},
   getDataRange:()=>sh.getRange(1,1,Math.max(1,last()),width()),
   getRange(r,c,nr=1,nc=1){if(typeof r==='string'){const R=new Proxy({},{get:()=>()=>R});return R}
    const R={getValues:()=>Array.from({length:nr},(_,i)=>Array.from({length:nc},(_,j)=>cell(r+i,c+j))),
     getValue:()=>cell(r,c),setValue(v){(d[r-1]=d[r-1]||[])[c-1]=v==null?'':v;return R},
     setValues(v){v.forEach((row,i)=>row.forEach((x,j)=>{(d[r+i-1]=d[r+i-1]||[])[c+j-1]=x==null?'':x}));return R}};
    R.clearContent=()=>{for(let i=0;i<nr;i++)for(let j=0;j<nc;j++)if(d[r+i-1])d[r+i-1][c+j-1]='';return R};R.getDisplayValues=()=>R.getValues().map(x=>x.map(String));
    for(const k of ['setFontWeight','setBackground','setNumberFormat','setFontColor','setWrap'])R[k]=()=>R;return R}};return sh};
 const ss={getSheetByName:n=>sheets[n]||null,insertSheet:n=>sheets[n]=mk(n),getId:()=>'x',getName:()=>'SIM',getSheets:()=>Object.values(sheets)};
 return {ss,props,cache,held:false}}
function load(dir,W,opt={}){const log=[];const me=()=>({getEmail:()=>'o@x.test'});const P={getProperty:k=>k in W.props?W.props[k]:null,setProperty(k,v){W.props[k]=String(v)},deleteProperty(k){delete W.props[k]},getProperties:()=>({...W.props}),getKeys:()=>Object.keys(W.props)};
 const C={get:k=>k in W.cache?W.cache[k]:null,put(k,v){W.cache[k]=String(v)},remove(k){delete W.cache[k]}};
 const pad=n=>String(n).padStart(2,'0');
 const ctx={console,Logger:{log:x=>log.push(String(x))},SpreadsheetApp:{getActiveSpreadsheet:()=>W.ss,openById:()=>W.ss,flush(){}},
  PropertiesService:{getScriptProperties:()=>P},CacheService:{getScriptCache:()=>C},Session:{getActiveUser:me,getEffectiveUser:me,getScriptTimeZone:()=>'Asia/Kolkata'},
  LockService:{getScriptLock:()=>({waitLock(){if(opt.onWait){const f=opt.onWait;opt.onWait=null;f()}if(W.held)throw Error('lock busy');W.held=true},releaseLock(){W.held=false}})},
  Utilities:{DigestAlgorithm:{SHA_256:1},Charset:{UTF_8:1},computeDigest:(a,x)=>[...crypto.createHash('sha256').update(x).digest()],getUuid:()=>crypto.randomUUID(),sleep(){},formatDate:(d,z,f)=>f.replace('yyyy',d.getFullYear()).replace('MM',pad(d.getMonth()+1)).replace('dd',pad(d.getDate())).replace('HH',pad(d.getHours())).replace('mm',pad(d.getMinutes())).replace('ss',pad(d.getSeconds())),base64Encode:b=>Buffer.from(b).toString('base64'),base64Decode:s=>[...Buffer.from(s,'base64')]},
  ScriptApp:{getProjectTriggers:()=>[]},UrlFetchApp:{fetch(){throw Error('NETWORK BLOCKED')}},HtmlService:{},DriveApp:{getFileById:()=>({makeCopy(){if(W.failBackup)throw Error('drive full');W.backups=(W.backups||0)+1}}),getFoldersByName:()=>({hasNext:()=>true,next:()=>({})})},ContentService:{}};
 vm.createContext(ctx);
 const src=fs.readdirSync(dir).filter(f=>f.endsWith('.js')).sort((a,b)=>(b==='Config.js')-(a==='Config.js')).map(f=>fs.readFileSync(path.join(dir,f),'utf8')).join('\n');
 vm.runInContext(src,ctx);return {ctx,log,opt,run:c=>vm.runInContext(c,ctx)}}
module.exports={world,load};
