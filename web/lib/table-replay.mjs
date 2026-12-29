// Replay a predeclared two-column analysis against an independently held UTF-8 CSV.
// Persist only the byte fingerprint, column positions and approved aggregate.
import { parseCSV, detectDelimiter } from './csv.mjs';
import { pairedTTest, tTest2, pearson, ols, variance } from './stats.mjs';

export const RECIPE_VERSION='cerebro-table-recipe-v1';
const REPORT_VERSION='cerebro-table-report-v1';
export const TABLE_LIMIT=4*1024*1024;
export const METHODS = Object.freeze({
  paired:'Paired mean difference',welch:'Welch two-group comparison',
  pearson:'Pearson correlation',slope:'Simple linear regression'
});
const check=(value,message)=>{if(!value) throw Error(message);};
const valid=v=>typeof v==='string' && /^[0-9a-f]{64}$/.test(v);
const text=s=>new TextEncoder().encode(s);
const hash=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
const same=(obj,names)=>!!obj && typeof obj==='object' && !Array.isArray(obj) &&
  Object.keys(obj).length===names.length && names.every(k=>Object.hasOwn(obj,k));
const number=/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
const missing=/^(?:na|n\/a|null|\.)?$/i;

// Check that blank rows or quote placement will never silently alter a denominator.
function validateShape(source,delimiter) {
  let inside=false, after=false, started=false, meaningful=false, columns=1, lines=0,cells=0;
  const end=()=>{
    check(meaningful,'Blank or fully empty rows are not supported. Retain a unique participant code on every row.');
    lines++; cells+=columns;
    check(lines<=50001 && cells<=750000,'Limit input to 50,000 records and 750,000 cells.');
    meaningful=after=started=false; columns=1;
  };
  for(let i=0;i<source.length;i++) {
    const c=source[i];
    if(inside) {
      if(c==='"' && source[i+1]==='"') {i++;meaningful=true;}
      else if(c==='"'){inside=false;after=true;}
      else if(!/\s/.test(c)) meaningful=true;
    } else if(c===delimiter) {
      started=after=false;
      check(++columns<=100,'Use up to 100 columns.');
    } else if(c==='\r'||c==='\n') {
      if(c==='\r'&&source[i+1]==='\n')i++;
      end();
    } else if(c==='"'&&!started&&!after) {
      inside=started=true;
    } else {
      check(!after && c!=='"','Invalid quote placement in the table.');
      started=true;
      if(!/\s/.test(c))meaningful=true;
    }
  }
  check(!inside,'Incomplete quoted field.');
  if(started||columns>1)end();
}

export function tableFromBytes(bytes) {
  check(bytes instanceof Uint8Array && bytes.length && bytes.length<=TABLE_LIMIT,'Choose a nonempty UTF-8 file up to 4 MiB.');
  const raw=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  check(!raw.includes('\0'),'Binary records are not supported.');
  const delimiter=detectDelimiter(raw);
  validateShape(raw,delimiter);
  const data=parseCSV(raw,{delimiter});
  check(data.headers.every(h=>h.length<=128),'Column names must be 128 characters or shorter.');
  return data;
}

function normalize(spec,fields) {
  check(same(spec,['method','id','x','y','missing']),'Unknown recipe fields.');
  const {method,id,x,y,missing}=spec;
  check(typeof method==='string'&&Object.hasOwn(METHODS,method),'Choose a supported method.');
  check(['stop','complete'].includes(missing),'Choose a missing-data policy.');
  check([id,x,y].every(i=>Number.isInteger(i)&&i>=0&&i<fields)&&new Set([id,x,y]).size===3,
    'Choose three different columns for the person and both measurements.');
  return {method,id,x,y,missing};
}

export async function freezeTable(bytes,spec) {
  return freezeParsed(bytes,spec,tableFromBytes(bytes));
}

async function freezeParsed(bytes,spec,data) {
  const plan=normalize(spec,data.headers.length);
  const fileSha256=await hash(bytes);
  const body={schema:RECIPE_VERSION,fileSha256,fields:data.headers.length,records:data.rows.length,plan};
  return {...body,sha256:await hash(text(JSON.stringify(body)))};
}

const round=n=>{
  check(Number.isFinite(n),'The requested result is undefined. Check variance and scale.');
  return Number(n.toPrecision(12));
};
const estimate=(value,p,ci,df)=>({value:round(value),p:round(p),interval95:ci.map(round),df:round(df)});
function score(rows,plan) {
  const x=[],y=[],people=new Set();
  let missingX=0,missingY=0,both=0;
  for(const row of rows) {
    const code=row[plan.id].toLowerCase();
    check(code.length>0 && code.length<=100 && !missing.test(code) && !['nan','none','unknown'].includes(code) && !people.has(code),
      'A person code is absent or repeated. Provide one independent record per person.');
    people.add(code);
    const a=row[plan.x], b=row[plan.y], missA=missing.test(a),missB=missing.test(b);
    for (const value of [a,b]) check(missing.test(value) || (number.test(value)&&Number.isFinite(Number(value))&&Math.abs(Number(value))<=1e12),
      'A selected measurement is invalid. Only empty, NA, N/A, null or a dot count as missing.');
    if(plan.method==='welch'&&!missA)check(a==='0'||a==='1','The Welch group column must use exactly 0 and 1.');
    missingX+=Number(missA); missingY+=Number(missB); both+=Number(missA&&missB);
    if(missA||missB)continue;
    x.push(Number(a));y.push(Number(b));
  }
  const used=x.length, dropped=rows.length-used;
  check(!dropped || plan.missing==='complete','The frozen policy stops on missing measurements. No rows were silently removed.');
  check(used>=5,'At least five complete independent people are required.');
  const counts={used,dropped,missingX,missingY,both};
  let output;
  if(plan.method==='paired') {
    const r=pairedTTest(y,x);
    check(r.sd>0,'Paired differences have zero variation.');
    output=estimate(r.meanDiff,r.p,r.ci,r.df);
  } else if(plan.method==='welch') {
    const a=y.filter((_,i)=>x[i]===1), b=y.filter((_,i)=>x[i]===0);
    check(a.length>=5&&b.length>=5,'Each group needs five or more complete records.');
    check(variance(a)+variance(b)>0,'Both groups have zero variation.');
    const r=tTest2(a,b);
    output=estimate(r.diff,r.p,r.ci,r.df);
    counts.group1=a.length;counts.group0=b.length;
  } else {
    check(variance(x)>0 && variance(y)>0,'Both columns must vary.');
    const r=pearson(x,y);
    check(Math.abs(r.r)<1-1e-12,'Nearly exact linear dependence leaves no reliable residual uncertainty.');
    if(plan.method==='pearson') output=estimate(r.r,r.p,r.ci,r.df);
    else {
      // Standardize before least squares so large offsets cannot dominate X'X.
      const average=values=>values.reduce((s,v)=>s+v,0)/values.length;
      const mx=average(x),my=average(y),sd=Math.sqrt(variance(x));
      const fit=ols(x.map(v=>[(v-mx)/sd]),y.map(v=>v-my));
      const slope=fit.coef[1];
      output=estimate(slope.estimate/sd,slope.p,slope.ci.map(v=>v/sd),fit.df);
      output.rSquared=round(fit.r2);
    }
  }
  return {counts,estimate:output};
}

export async function runTable(bytes,recipe) {
  check(same(recipe,['schema','fileSha256','fields','records','plan','sha256']) &&
    recipe.schema===RECIPE_VERSION && valid(recipe.fileSha256) && valid(recipe.sha256),'Invalid recipe or version.');
  recipe=structuredClone(recipe);
  const data=tableFromBytes(bytes);
  const canonical=await freezeParsed(bytes,recipe.plan,data);
  check(recipe.fileSha256===canonical.fileSha256,'Source bytes have changed. Use the identical file.');
  check(recipe.fields===canonical.fields&&recipe.records===canonical.records&&recipe.sha256===canonical.sha256,
    'Recipe digest or table shape differs from the frozen version.');
  const result=score(data.rows,canonical.plan);
  const body={schema:REPORT_VERSION,recipe:canonical,result};
  return {...body,sha256:await hash(text(JSON.stringify(body)))};
}

export async function checkTable(bytes,raw) {
  check(typeof raw==='string' && raw.length<=8192,'Choose the original recipe or report file.');
  const obj=JSON.parse(raw);
  const report=obj?.schema===REPORT_VERSION;
  const actual=await runTable(bytes,report?obj.recipe:obj);
  const expected=report?actual:actual.recipe;
  check(JSON.stringify(expected)===raw.trim(),'The saved file does not reproduce in this engine. Check the source, method and original export format.');
  return {report,actual};
}
