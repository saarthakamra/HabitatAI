import { useEffect, useState } from 'react'
import { Sparkles } from 'lucide-react'
import { purposes } from './purpose'
import { api, categories, money, names } from './model'
import type { Catalogue, Category, Items } from './model'
import { interpret, unsupportedPlacement } from './intent'
import type { Request } from './intent'

export function RequestPanel({base,items,catalogue,total,walkingArea,busy,apply}:{base:Request;items:Items;catalogue:Catalogue;total?:number;walkingArea?:number;busy:boolean;apply:(r:Request)=>Promise<boolean>}) {
  const [text,setText]=useState('')
  const [provider,setProvider]=useState<'gemini'|'local'>('local')
  type AssistantStatus={provider:'gemini'|'local';layoutContract?:number;usage?:{day:number;rpd:number;tokens:number;tpd:number}}
  const [compatible,setCompatible]=useState(false)
  const [usage,setUsage]=useState<AssistantStatus['usage']>()
  const [reading,setReading]=useState(false)
  const [problem,setProblem]=useState('')
  const [reviewedText,setReviewedText]=useState('')
  const [previous,setPrevious]=useState('')
  const [showFields,setShowFields]=useState(false)
  const [budgetCleared,setBudgetCleared]=useState(false)
  const [preview,setPreview]=useState<ReturnType<typeof interpret>|null>(null)
  const example=items.desk?'Keep the desk, stay under ₹35,000, and give me more walking space.':'Include a desk, stay under ₹35,000, and give me more walking space.'
  const draft=preview?.request
  useEffect(()=>{api<AssistantStatus>('assistant/status').then(result=>{
    setProvider(result.provider);setUsage(result.usage);setCompatible((result.layoutContract??0)>=3)
  }).catch(()=>{})},[])
  async function parse(value:string,offline=false) {
    const starting=draft??base
    setBudgetCleared(false)
    setProblem('')
    setReviewedText('')
    const limitation=unsupportedPlacement(value)
    if(limitation&&(offline||provider==='local'||!compatible)) {
      setPreview(null)
      setProblem(limitation)
      return
    }
    const local=interpret(value,starting,items,catalogue)
    if(offline||provider==='local'||!compatible||(!limitation&&local.understood>0&&local.notes.length===0)) {
      setPreview(local)
      setPrevious(value)
      setReviewedText(value)
      return
    }
    setReading(true)
    try {
      const result=await api<Request & {notes:string[];quantities?:{category:Category;count:number}[];pairs?:{first:Category;second:Category;relation?:'beside'|'under'}[];needsClarification?:boolean}>('assistant/interpret',{text:value,previous:previous===value?undefined:previous,total,walking_area:walkingArea,
        draft:{budget:local.request.budget,furniture:local.request.furniture,walking:local.request.walking,cheaper:local.request.cheaper??false,preserveWalking:local.request.preserveWalking??false,notes:[],
          quantities:categories.flatMap(category=>{
            const count=local.request.counts[category]
            return count&&count>1&&count<=12?[{category,count}]:[]
          })},
        items:Object.fromEntries(categories.flatMap(category=>items[category]?[[category,items[category]?.sku]]:[]))})
      const {notes,quantities,pairs,needsClarification,...request}=result
      const counts={...local.request.counts,...Object.fromEntries((quantities??[]).map(edit=>[edit.category,edit.count]))}
      const sideBySide=[...new Set([...local.request.sideBySide,...(pairs??[]).filter(p=>p.relation!=='under'&&p.first===p.second).map(p=>p.first)])]
      const beside=[...local.request.beside]
      const under=[...local.request.under]
      for(const {first,second,relation} of pairs??[]) {
        if(relation==='under') {
          if(!under.some(pair=>pair[1]===second)) under.push([first,second])
          continue
        }
        if(first!==second&&!beside.some(pair=>pair.includes(first)&&pair.includes(second))) beside.push([first,second])
      }
      setPreview({request:{...request,counts,sideBySide,beside,under,purpose:local.request.purpose,productChoices:local.request.productChoices,decorate:local.request.decorate},
        notes,understood:needsClarification?0:1})
      setPrevious(value)
      setReviewedText(value)
    } catch(error) {
      setProblem(error instanceof Error?error.message:'Gemini could not interpret the request.')
    } finally {
      setReading(false)
      api<AssistantStatus>('assistant/status').then(result=>setUsage(result.usage)).catch(()=>{})
    }
  }
  return <section className="request-panel">
    <div className="request-heading"><Sparkles size={17}/><label htmlFor="room-request">Tell us what you need</label></div>
    <textarea id="room-request" rows={2} value={text} maxLength={500} placeholder={example}
      disabled={busy||reading} onChange={e=>{setText(e.target.value);setProblem('')}}/>
    <div className="request-actions">
      <button className="text-button" disabled={busy||reading} onClick={()=>{setText(example)}}>Try an example</button>
      <button className="secondary" disabled={busy||reading||!text.trim()} onClick={()=>void parse(text)}>{reading?'Understanding…':'Preview request'}</button>
    </div>
    <p className="micro">{provider==='gemini'&&!compatible?'This server is running an older HabitatAI version. Restart it to enable the updated Gemini interpreter.':provider==='gemini'?'Gemini · sends request text and furniture context to Google.':<>Offline phrase matching · <a href={`http://127.0.0.1:8001/`}>Open the Gemini-enabled studio</a></>}</p>
    {usage&&<p className="micro">Gemini in the last 24 hours: {usage.day}/{usage.rpd} calls · {usage.tokens.toLocaleString()}/{usage.tpd.toLocaleString()} tokens</p>}
    {problem&&<div role="alert" className="request-note">{problem} {provider==='gemini'&&!unsupportedPlacement(text)&&<button className="text-button" onClick={()=>void parse(text,true)}>Preview offline</button>}</div>}
    {preview&&draft&&<div className="request-preview">
      <strong>Review the request</strong>
      {draft.decorate&&<p className="micro">Add optional décor where space and budget allow.</p>}
      {Object.entries(draft.productChoices??{}).filter(([slot,sku])=>catalogue[sku]&&draft.furniture[catalogue[sku].category]!=='omit').map(([slot,sku])=>
        <p className="micro" key={slot}>Use {catalogue[sku].name}</p>)}
      {draft.purpose&&<p className="micro">{purposes[draft.purpose].label}</p>}
      {draft.beside?.filter(pair=>pair.every(cat=>draft.furniture[cat]!=='omit')).map(([a,b])=><p className="micro" key={a+'|'+b}>{names[a]} beside {names[b]}</p>)}
      {draft.under?.filter(pair=>pair.every(cat=>draft.furniture[cat]!=='omit')).map(([a,b])=><p className="micro" key={a+'|'+b}>{names[a]} under {names[b]}</p>)}
      {preview.notes.map((note,i)=><p className="request-note" key={i}>{note}</p>)}
      <p className="micro">{budgetCleared?'Enter a budget cap':`${money(draft.budget)} cap`}{draft.cheaper?' · Spend less than current layout':''}{draft.walking?' · Prefer more walking space':''}{draft.preserveWalking?' · Keep current walking area':''}</p>
      {categories.some(category=>draft.furniture[category]==='lock')&&<p className="micro">Keep in place: {categories.filter(category=>draft.furniture[category]==='lock').map(category=>names[category]).join(', ')}</p>}
      {categories.filter(cat=>(draft.counts?.[cat]??1)>1&&draft.furniture[cat]!=='omit').map(cat=><p className="micro" key={cat}>{draft.counts?.[cat]} × {names[cat]}{draft.sideBySide?.includes(cat)?' · side by side':''}</p>)}
      <button className="text-button" aria-expanded={showFields} onClick={()=>setShowFields(!showFields)}>{showFields?'Hide settings':'Edit settings'}</button>
      {showFields&&<><div className="request-fields">
        <label>Budget cap (₹)<input type="text" inputMode="numeric" disabled={busy} value={budgetCleared?'':draft.budget} onChange={e=>{
          const value=e.target.value.replace(/[^0-9]/g,'')
          setBudgetCleared(value==='')
          if(value!=='') setPreview({...preview,request:{...draft,budget:Number(value)}})
        }}/></label>
        {categories.map(category=><label key={category}>{names[category]}<select disabled={busy} value={draft.furniture[category]} onChange={e=>setPreview({...preview,request:{...draft,
          furniture:{...draft.furniture,[category]:e.target.value as Request['furniture'][typeof category]}}})}>
          <option value="include">Include</option><option value="omit">Omit</option>{items[category]&&<option value="lock">Lock in place</option>}
        </select></label>)}
      </div>
      <div className="request-fields">{categories.filter(cat=>draft.furniture[cat]!=='omit').map(cat=><label key={cat}>{names[cat]} quantity<input type="number" min="1" max="12" value={draft.counts?.[cat]??1} onChange={e=>setPreview({...preview,request:{...draft,counts:{...draft.counts,[cat]:Number(e.target.value)}}})}/></label>)}</div>
      {draft.beside?.map(([a,b])=><button className="text-button" key={a+'|'+b} disabled={busy||reading} onClick={()=>setPreview({...preview,request:{...draft,
        beside:draft.beside?.filter(pair=>pair[0]!==a||pair[1]!==b)??[]}})}>Remove {names[a]} beside {names[b]}</button>)}
      {draft.under?.map(([a,b])=><button className="text-button" key={a+'|'+b} disabled={busy||reading} onClick={()=>setPreview({...preview,request:{...draft,
        under:draft.under?.filter(pair=>pair[0]!==a||pair[1]!==b)??[]}})}>Remove {names[a]} under {names[b]}</button>)}
      <label className="walking-option"><input type="checkbox" checked={draft.walking} disabled={busy} onChange={e=>setPreview({...preview,request:{...draft,walking:e.target.checked}})}/> Prefer more walking space</label>
      {total!==undefined&&<label className="walking-option"><input type="checkbox" checked={draft.cheaper??false} disabled={busy||reading} onChange={e=>setPreview({...preview,request:{...draft,cheaper:e.target.checked}})}/> Spend less than current layout</label>}
      {walkingArea!==undefined&&<label className="walking-option"><input type="checkbox" checked={draft.preserveWalking??false} disabled={busy||reading} onChange={e=>setPreview({...preview,request:{...draft,preserveWalking:e.target.checked}})}/> Preserve current walking area</label>}</> }
      <div className="request-actions"><button className="text-button" onClick={()=>setPreview(null)} disabled={busy}>Dismiss</button>
        <button className="primary" disabled={busy||reading||reviewedText!==text||preview.understood===0||budgetCleared||!Number.isInteger(draft.budget)||draft.budget<0||draft.budget>1000000||categories.some(c=>draft.furniture[c]!=='omit'&&(!Number.isInteger(draft.counts?.[c]??1)||(draft.counts?.[c]??1)<1||(draft.counts?.[c]??1)>12))||categories.reduce((n,c)=>n+(draft.furniture[c]==='omit'?0:draft.counts?.[c]??1),0)>12||categories.every(c=>draft.furniture[c]==='omit')||categories.some(c=>draft.furniture[c]==='lock'&&!items[c])}
          onClick={()=>void apply(draft).then(success=>{if(success){setPreview(null);setText('');setShowFields(false)}})}>Apply & redesign</button>
      </div>
    </div>}
  </section>
}
