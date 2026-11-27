import '@fontsource/instrument-sans/400.css'
import '@fontsource/instrument-sans/500.css'
import '@fontsource/instrument-sans/600.css'
import '@fontsource/instrument-sans/700.css'
import '@fontsource/ibm-plex-mono/400.css'
import './styles.css'
import { createRoot } from 'react-dom/client'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import {
  BedDouble, BookOpen, Box, Camera, Check, LampFloor, RectangleHorizontal, Armchair, Table2, CircleAlert, DoorOpen, DraftingCompass, ExternalLink, Footprints,
  Layers3, LockKeyhole, Monitor, Moon, Sun, RotateCcw, ScanLine, Shirt, SlidersHorizontal, Upload,
} from 'lucide-react'
import { Blueprint } from './Blueprint'
import { RequestPanel } from './RequestPanel'
import type { Request } from './intent'
import { purposes } from './purpose'
import type { Purpose } from './purpose'
import { examples } from './examples'
import PhotoMapper from './PhotoMapper'
import { api, categories, instanceIds, money, names, sample, sampleGeometry, streamLayout, walls } from './model'
import type { Catalogue, Category, Geometry, Item, Items, Layout, LayoutProgress, Opening, Plan, Point, Product, Room, Routes } from './model'

const Scene = lazy(() => import('./Scene'))
const icons = {bed:BedDouble,desk:Monitor,wardrobe:Shirt,shelf:BookOpen,lamp:LampFloor,rug:RectangleHorizontal,chair:Armchair,table:Table2}
const budgetDefault=60000
const cataloguePageSize=4
type MinimumItem = {slot:string; sku:string; price:number; locked:boolean; selected:boolean}
type LayoutDiagnostic = {summary:string; seconds:number; rejected:number; reasons:{message:string; count:number}[]}
type SolverResult = {status:'ok'|'timeout'|'budget'|'infeasible'|'error'; minimum?:number; minimumItems?:MinimumItem[]; layouts:Layout[]; diagnostic?:LayoutDiagnostic}
type FailedAttempt = {
  summary:string
  diagnostic?:LayoutDiagnostic
  estimate?:{total:number; items:MinimumItem[]}
  cap:number
  room:Room
  rules:string[]
}
type Snapshot = {layout:Layout; budget:number; locked:Items; alternatives:Layout[]; walking:boolean; productChoices:Record<string,string>; paired:Category[]; purpose:Purpose}

const layoutStages = {
  budget: {step:1, title:'Checking the budget and required pieces', progress:8},
  options: {step:2, title:'Preparing furniture sizes and placements', progress:24},
  search: {step:3, title:'Searching for a layout with clear walking routes', progress:34},
  decor: {step:4, title:'Fitting optional décor', progress:91},
  report: {step:4, title:'Preparing the design report', progress:97},
}

function SearchProgress({event}:{event:LayoutProgress}) {
  const {stage,elapsed,searchLimit}=event
  const {title,step,progress}=layoutStages[stage]
  const percent=stage==='search'?progress+Math.round(53*Math.min(1,elapsed/searchLimit)):progress
  return <div className="layout-progress">
    <div role="status" className="layout-progress-heading"><span>Step {step} of 4</span><strong>{title}</strong></div>
    <progress value={percent} max={100} aria-label="Estimated layout progress"/>
    <div className="layout-progress-time"><span>{elapsed}s elapsed</span>
      {stage==='search'&&<span>Up to {searchLimit}s for the search</span>}
    </div>
  </div>
}

function ProductPhoto({product}:{product:Product}) {
  const [failed,setFailed]=useState(false)
  const Icon=icons[product.category]
  return <div className="product-photo">
    {product.imageUrl&&!failed
      ?<img src={product.imageUrl} alt="" loading="lazy" decoding="async" onError={()=>setFailed(true)}/>
      :<span><Icon size={24} aria-hidden="true"/>Photo unavailable</span>}
  </div>
}

function initialDarkMode() {
  try {
    const saved = localStorage.getItem('habitat-theme')
    if (saved === 'light' || saved === 'dark') return saved === 'dark'
  } catch {
    // The system preference also works when storage is unavailable.
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

function App() {
  const [darkMode,setDarkMode]=useState(initialDarkMode)
  useEffect(()=>{
    document.documentElement.dataset.theme=darkMode?'dark':'light'
  },[darkMode])

  function toggleTheme() {
    const next=!darkMode
    setDarkMode(next)
    try {localStorage.setItem('habitat-theme',next?'dark':'light')} catch {
      // The toggle continues to work for this session.
    }
  }
  const [catalogue,setCatalogue]=useState<Catalogue>({})
  const [plan,setPlan]=useState<Plan|null>(null)
  const [geometry,setGeometry]=useState<Geometry>(sampleGeometry)
  const [points,setPoints]=useState<Point[]>([])
  const [measure,setMeasure]=useState(false)
  const [length,setLength]=useState('')
  const [room,setRoom]=useState<Room|null>(null)
  const [layout,setLayout]=useState<Layout|null>(null)
  const [alternatives,setAlternatives]=useState<Layout[]>([])
  const [source,setSource]=useState<'demo'|'ikea'>('ikea')
  const [walking,setWalking]=useState(false)
  const [budget,setBudget]=useState<number|''>(budgetDefault)
  const [acceptedBudget,setAcceptedBudget]=useState(budgetDefault)
  const [productChoices,setProductChoices]=useState<Record<string,string>>({})
  const [layoutContract,setLayoutContract]=useState<number|null>(null)
  const [catalogueQuery,setCatalogueQuery]=useState('')
  const [catalogueCategory,setCatalogueCategory]=useState<Category|''>('')
  const [cataloguePage,setCataloguePage]=useState(0)
  const [purpose,setPurpose]=useState<Purpose>('bedroom')
  const [paired,setPaired]=useState<Category[]>([])
  const [required,setRequired]=useState<Category[]>(['bed','desk','wardrobe'])
  const [locked,setLocked]=useState<Items>({})
  const [undo,setUndo]=useState<Snapshot|null>(null)
  const [selected,setSelected]=useState<string|null>(null)
  const [view,setView]=useState<'plan'|'3d'>('plan')
  const [paths,setPaths]=useState(false)
  const [invalid,setInvalid]=useState<Item|null>(null)
  const [busy,setBusy]=useState('')
  const [layoutProgress,setLayoutProgress]=useState<LayoutProgress|null>(null)
  const [error,setError]=useState('')
  const [failedAttempt,setFailedAttempt]=useState<FailedAttempt|null>(null)
  const costEstimate=failedAttempt?.estimate
  const [help,setHelp]=useState(false)
  const [example,setExample]=useState(0)
  const [photoOpen,setPhotoOpen]=useState(false)
  const fileInput=useRef<HTMLInputElement>(null)
  const lockedKeys=new Set(Object.keys(locked))
  const done=Boolean(layout&&room)
  const chosen=selected?layout?.items[selected]:undefined
  const chosenProduct=chosen?catalogue[chosen.sku]:null
  const validBudget=budget!==''&&budget<=1000000
  const reportBudget=failedAttempt?.cap??(validBudget?budget:acceptedBudget)
  const difference=layout?reportBudget-layout.total:0
  const ikeaProducts=Object.entries(catalogue).filter(([,product])=>product.source==='IKEA India')
  const catalogueTerm=catalogueQuery.trim().toLowerCase()
  const matchingProducts=ikeaProducts.filter(([sku,product])=>
    (!catalogueCategory||product.category===catalogueCategory)&&
    `${product.name} ${names[product.category]} ${sku}`.toLowerCase().includes(catalogueTerm))
  const pageCount=Math.ceil(matchingProducts.length/cataloguePageSize)
  const currentCataloguePage=Math.max(0,Math.min(cataloguePage,pageCount-1))
  const firstProduct=currentCataloguePage*cataloguePageSize
  const visibleProducts=matchingProducts.slice(firstProduct,firstProduct+cataloguePageSize)

  useEffect(()=>{api<{layoutContract?:number}>('assistant/status').then(result=>setLayoutContract(result.layoutContract??0)).catch(()=>setLayoutContract(0))},[])
  useEffect(()=>{api<Catalogue>('catalogue').then(setCatalogue).catch(e=>setError(e.message))},[])
  useEffect(()=>{void import('./Scene')},[])

  function beginReview(result:Plan,span?:number) {
    setFailedAttempt(null)
    setPlan(result);setGeometry(result.geometry);setRoom(null);setLayout(null);setAlternatives([])
    setUndo(null);setLocked({});setWalking(false);setSelected(null);setView('plan');setPaths(false);setInvalid(null)
    const {x,y,width}=result.geometry
    setPoints(span?[[x,y],[x+width,y]]:[])
    setLength(span?String(span):'');setMeasure(!span)
    if(!result.detected) setError('The room outline needs review. Adjust the rectangle and add an entrance before confirming.')
  }

  async function analyze(file?:File) {
    setError('')
    if(!file&&example!==0) {
      const selected=examples[example]
      beginReview(selected.plan,selected.span)
      return
    }
    setBusy('Analyzing floor plan')
    try {
      const data=new FormData()
      const upload=file??new File([await (await fetch(sample.image)).blob()],'sample.png',{type:'image/png'})
      data.set('file',upload)
      beginReview(await api<Plan>('parse',data),file?undefined:400)
    } catch(e) {setError((e as Error).message)}
    finally {setBusy('')}
  }

  function editGeometry(key:'x'|'y'|'width'|'height',value:number) {
    setGeometry({...geometry,[key]:value})
    setError('')
  }

  function editOpening(kind:Opening['kind'],patch:Partial<Opening>) {
    const found=geometry.openings.find(o=>o.kind===kind)
    const added:Opening={kind,wall:kind==='door'?'bottom':'top',start:35,size:90}
    setGeometry({...geometry,openings:[...geometry.openings.filter(o=>o.kind!==kind),{...(found??added),...patch}]})
  }

  function confirmRoom(): Room|null {
    if(!plan||points.length!==2||Number(length)<=0) {
      setError('Mark two points on the blueprint and enter their measured distance.');return null
    }
    const pixels=Math.hypot(points[0][0]-points[1][0],points[0][1]-points[1][1])
    if(pixels<8) {setError('Choose two reference points farther apart.');return null}
    if(geometry.x<0||geometry.y<0||geometry.x+geometry.width>plan.width||geometry.y+geometry.height>plan.height) {
      setError('Keep the room outline inside the blueprint.');return null
    }
    const scale=Number(length)/pixels
    const converted={width:Math.round(geometry.width*scale),height:Math.round(geometry.height*scale),
      openings:geometry.openings.map(o=>({...o,start:Math.round(o.start*scale),size:Math.round(o.size*scale)}))}
    if(!converted.openings.some(o=>o.kind==='door')) {setError('Add and confirm the entrance door.');return null}
    return converted
  }

  function snapshot() {
    if(layout) setUndo({layout,budget:acceptedBudget,locked,alternatives,walking,productChoices,paired,purpose})
  }

  async function generate(request?:Request):Promise<boolean> {
    const nextBudget=request?.budget??budget
    setFailedAttempt(null)
    if(nextBudget===''||!Number.isInteger(nextBudget)||nextBudget<0||nextBudget>1000000) {
      setError('Enter a whole-rupee budget between ₹0 and ₹10,00,000.')
      return false
    }
    const solverBudget=request?.cheaper&&layout?Math.min(nextBudget,Math.max(0,layout.total-1)):nextBudget
    const nextWalking=request?.walking??walking
    const nextRequired=request?categories.flatMap(cat=>request.furniture[cat]==='omit'?[]:
      Array.from({length:request.counts?.[cat]??1},()=>cat)):required
    const slots=instanceIds(nextRequired)
    const nextChoices=Object.fromEntries(Object.entries(request?.productChoices??productChoices)
      .filter(([slot,sku])=>slots.includes(slot)&&catalogue[sku]))
    const nextLocked:Items=request&&!request.decorate?Object.fromEntries(slots.flatMap(slot=>{
      const category=slot.split(':')[0] as Category
      const item=layout?.items[slot]
      return item&&(request.furniture[category]==='lock'||(slot.includes(':')&&locked[slot]))?[[slot,item]]:[]
    })):locked
    const nextPaired=(request?.sideBySide??paired).filter(cat=>nextRequired.filter(kind=>kind===cat).length>1)
    const adjacent:[string,string][] = nextPaired.flatMap(cat=>{
      const group=slots.filter(slot=>slot.split(':')[0]===cat)
      return group.slice(1).map((slot,index):[string,string]=>[group[index],slot])
    })
    const crossPairs=request?request.beside??[]:(layout?.adjacent??[]).filter(([a,b])=>a.split(':')[0]!==b.split(':')[0])
    adjacent.push(...crossPairs.filter(([a,b])=>slots.includes(a)&&slots.includes(b)))
    const under=(request?request.under??[]:layout?.under??[]).filter(([a,b])=>slots.includes(a)&&slots.includes(b))
    if((layoutContract??0)<3&&(under.length||adjacent.length||Object.keys(nextChoices).length||new Set(nextRequired).size!==nextRequired.length)) {
      setError('Restart the HabitatAI server to apply multiple pieces, exact product choices, or placement relationships.')
      return false
    }
    if(request?.decorate&&(layoutContract??0)<4) {
      setError('Restart the HabitatAI server to apply budget-aware décor suggestions.')
      return false
    }
    if(!nextRequired.length) {setError('Choose at least one furniture category.');return false}
    const target=room??confirmRoom()
    if(!target) return false
    if(!Object.keys(catalogue).length) {setError('The catalogue did not load. Check that the local API is running and reload the studio.');return false}
    setBusy(layout?'Finding a revised layout':'Finding a furnished layout');setError('');setInvalid(null)
    setLayoutProgress({stage:'budget',elapsed:0,searchLimit:45})
    const minimumWalking=request?.preserveWalking?layout?.walking_area??0:0
    try {
      const result=await streamLayout<SolverResult>({room:target,budget:solverBudget,source,required:nextRequired,locked:nextLocked,product_choices:nextChoices,adjacent,under,decorate:request?.decorate??false,prefer_walking:nextWalking,minimum_walking:minimumWalking,current:layout?.items??{}},setLayoutProgress)
      if(!result.layouts.length) {
        const summary=result.status==='budget'&&result.minimum!==undefined
          ?`Required items are at least ${money(result.minimum-solverBudget)} over the cap.`
          :result.diagnostic?.summary??'No verified layout was returned.'
        const slotName=(slot:string)=> {
          const [category,index]=slot.split(':')
          return names[category as Category]+(index?` ${index}`:'')
        }
        const rules=[
          ...adjacent.map(([a,b])=>`${slotName(a)} beside ${slotName(b)}`),
          ...under.map(([a,b])=>`${slotName(a)} under ${slotName(b)}`),
          ...Object.keys(nextLocked).map(slot=>`${slotName(slot)} locked in place`),
          ...Object.entries(nextChoices).map(([slot,sku])=>`${slotName(slot)} must use ${catalogue[sku].name}`),
        ]
        if(minimumWalking>0) rules.push(`Keep at least ${minimumWalking} m² of reachable floor space`)
        setFailedAttempt({
          summary, diagnostic:result.diagnostic, cap:solverBudget, room:target, rules,
          estimate:result.minimum!==undefined&&result.minimumItems?{total:result.minimum,items:result.minimumItems}:undefined,
        })
        setError(summary)
        return false
      }
      snapshot();setRoom(target);setLayout(result.layouts[0]);setAlternatives(result.layouts);setAcceptedBudget(nextBudget)
      if(request?.purpose) setPurpose(request.purpose)
      setBudget(nextBudget);setRequired(request?.decorate?Object.keys(result.layouts[0].items).map(slot=>slot.split(':')[0] as Category):nextRequired);setPaired(nextPaired);setProductChoices(nextChoices);setLocked(nextLocked);setWalking(nextWalking)
      setSelected(null);setView('3d');return true
    } catch(e){setError((e as Error).message);return false}
    finally {setLayoutProgress(null);setBusy('')}
  }

  function minimumCount(category:Category) {
    return Object.keys(locked).reduce((highest,slot)=>{
      const [kind,index]=slot.split(':')
      return kind===category?Math.max(highest,Number(index??1)):highest
    },0)
  }

  function setQuantity(category:Category,count:number) {
    const existing=required.filter(kind=>kind===category).length
    const actual=Math.min(12-required.length+existing,Math.max(minimumCount(category),count))
    const next=required.filter(kind=>kind!==category).concat(Array.from({length:actual},()=>category))
    const slots=new Set(instanceIds(next))
    setRequired(next)
    setProductChoices(Object.fromEntries(Object.entries(productChoices).filter(([slot])=>slots.has(slot))))
    if(actual<2) setPaired(paired.filter(kind=>kind!==category))
  }

  function toggleLock(category:string) {
    const item=layout?.items[category]
    if(!item) return
    const next={...locked}
    if(next[category]) delete next[category]
    else next[category]=item
    setLocked(next);setSelected(category)
  }

  function restore() {
    if(!undo) return
    setLayout(undo.layout);setBudget(undo.budget);setAcceptedBudget(undo.budget);setAlternatives(undo.alternatives);setFailedAttempt(null)
    setRequired(Object.keys(undo.layout.items).map(slot=>slot.split(':')[0] as Category));setLocked(undo.locked);setProductChoices(undo.productChoices);setPaired(undo.paired);setPurpose(undo.purpose);setWalking(undo.walking);setUndo(null);setError('');setInvalid(null)
  }

  async function move(category:string,item:Item) {
    if(!room||!layout||busy||locked[category]) return
    const items={...layout.items,[category]:item}
    setBusy('Checking placement');setError('');setInvalid(null)
    try {
      const result=await api<{valid:boolean;message?:string;routes:Routes;walking_area?:number}>('validate-placement',{room,items,adjacent:layout.adjacent??[],under:layout.under??[]})
      if(!result.valid) {setInvalid(item);setError(result.message??'This placement is blocked.');return}
      snapshot()
      setLayout({...layout,items,routes:result.routes,walking_area:result.walking_area,changes:[{category,text:`Moved ${catalogue[item.sku].name.toLowerCase()}`,saving:0}]})
      setAlternatives([])
    } catch(e) {setError((e as Error).message)}
    finally {setBusy('')}
  }

  return <div className="app">
    <header className="topbar">
      <div className="identity"><img className="brand-icon" src="/brand/habitat-mark.svg" alt="" width={40} height={40}/><div><strong>HabitatAI</strong><small>Room Studio</small></div></div>
      <div className="top-right"><span className="course">Samsung Innovation Campus</span>
        <button type="button" className="icon-button theme-toggle" title={darkMode?'Switch to light mode':'Switch to dark mode'}
          aria-label="Dark mode" aria-pressed={darkMode} onClick={toggleTheme}>{darkMode?<Sun size={17}/>:<Moon size={17}/>}</button>
        <button className="icon-button" title="Studio controls" aria-label="Studio controls" onClick={()=>setHelp(!help)}><span className="question">?</span></button></div>
    </header>
    {help&&<aside className="help"><strong>Studio controls</strong><p>Use Blueprint to drag furniture. Click a furniture row to inspect it, or use its lock to preserve it during redesign. In 3D, drag the room to orbit and scroll to zoom.</p><button className="secondary" onClick={()=>setHelp(false)}>Close</button></aside>}
    {photoOpen&&<PhotoMapper close={()=>setPhotoOpen(false)} complete={mapped=>{setPhotoOpen(false);setError('');beginReview(mapped,mapped.geometry.width)}}/>}
    <main className="workspace">
      <div className="project-header">
        <div><div className="project-label"><span/> {purposes[purpose].label.toUpperCase()} PROJECT</div><h1>Room studio</h1></div>
        <div className="pipeline" aria-label="Design progress">
          {[['Analyze',!plan],['Calibrate',Boolean(plan&&!room)],['Furnish',done]].map(([label,active],i)=><span key={String(label)} className={active?'current':''}><b>{i+1}</b>{label}</span>)}
        </div>
      </div>
      <div className="studio">
        <aside className="rail control">
          <div className="rail-head"><SlidersHorizontal size={17}/><h2>Requirements</h2></div>
          <div className="rail-body">
            <section><h3>Floor plan</h3>
              <label className="input-label" htmlFor="example">Example room</label>
              <select id="example" value={example} disabled={Boolean(busy)} onChange={e=>setExample(Number(e.target.value))}>
                {examples.map((item,index)=><option value={index} key={item.name}>{item.name}</option>)}
              </select>
              <div className="micro example-description">{examples[example].description}</div>
              <button className="primary full" disabled={Boolean(busy)} onClick={()=>void analyze()}><ScanLine size={17}/>{example===0?'Analyze sample plan':'Load example room'}</button>
              <button className="secondary full" disabled={Boolean(busy)} onClick={()=>fileInput.current?.click()}><Upload size={16}/>Upload floor plan</button>
              <button className="secondary full" disabled={Boolean(busy)} onClick={()=>setPhotoOpen(true)}><Camera size={16}/>Map a room photo</button>
              <input type="file" accept=".png,.jpg,.jpeg,.pdf" ref={fileInput} hidden onChange={e=>{const f=e.target.files?.[0];if(f)void analyze(f);e.target.value=''}}/>
              {!plan&&<div className="micro centered">PNG, JPG or one-page PDF</div>}
            </section>
            {plan&&!room&&<section className="calibrate">
              <h3>Confirm scale</h3>
              <button className="secondary full" disabled={Boolean(busy)} onClick={()=>{setPoints([]);setMeasure(true)}}><DraftingCompass size={16}/>Mark two points</button>
              <label className="input-label" htmlFor="length">Known distance (cm)</label>
              <input id="length" type="number" min="1" value={length} onChange={e=>setLength(e.target.value)}/>
              <details open={!plan.detected||!geometry.openings.some(o=>o.kind==='door')}>
                <summary>Edit outline and openings</summary>
                <div className="geometry-grid">{(['x','y','width','height'] as const).map(key=><label key={key}>{key.toUpperCase()}<input aria-label={key} type="number" value={geometry[key]} onChange={e=>editGeometry(key,Number(e.target.value))}/></label>)}</div>
                {(['door','window'] as const).map(kind=>{
                  const opening=geometry.openings.find(o=>o.kind===kind)
                  return <div className="opening-edit" key={kind}><div className="opening-title"><strong>{kind}</strong>
                    {opening&&<button className="text-button" onClick={()=>setGeometry({...geometry,openings:geometry.openings.filter(o=>o.kind!==kind)})}>Remove</button>}</div>
                    {opening?<><select aria-label={kind+' wall'} value={opening.wall} onChange={e=>editOpening(kind,{wall:e.target.value as Opening['wall']})}>{walls.map(w=><option key={w}>{w}</option>)}</select>
                      <div className="geometry-grid"><label>Start (px)<input type="number" value={opening.start} onChange={e=>editOpening(kind,{start:Number(e.target.value)})}/></label>
                      <label>Size (px)<input type="number" value={opening.size} onChange={e=>editOpening(kind,{size:Number(e.target.value)})}/></label></div></>:
                      <button className="secondary full" onClick={()=>editOpening(kind,{})}>Add {kind}</button>}
                  </div>
                })}
              </details>
            </section>}
            <section><label className="section-title" htmlFor="budget">Budget cap</label>
              <div className="budget-field"><span aria-hidden="true">₹</span><input id="budget" type="text" inputMode="numeric" disabled={Boolean(busy)} value={budget} aria-invalid={!validBudget} aria-describedby={!validBudget?'budget-hint':undefined} onChange={e=>{
                const value=e.target.value.replace(/[^0-9]/g,'')
                setBudget(value===''?'':Number(value))
                setFailedAttempt(null);setError('')
              }}/></div>
              {!validBudget&&<p className="micro" id="budget-hint">Enter a budget from ₹0 to ₹10,00,000.</p>}
              <div className="budget-presets">{[45000,60000].map(value=><button key={value} disabled={Boolean(busy)} className={budget===value?'active':''} onClick={()=>{setBudget(value);setFailedAttempt(null);setError('')}}>{money(value)}</button>)}</div>
            </section>
            <section><label htmlFor="catalogue" className="section-title">Furniture catalogue</label>
              <select id="catalogue" value={source} disabled={Boolean(busy)} onChange={e=>{
                const next=e.target.value as 'demo'|'ikea'
                setSource(next);setProductChoices({});setPaired([]);setPurpose('bedroom');setRequired(['bed','desk','wardrobe']);setLayout(null);setLocked({});setSelected(null);setUndo(null);setAlternatives([])
                setView('plan');setPaths(false);setInvalid(null);setError('');setFailedAttempt(null)
              }}><option value="demo">HabitatAI demo</option><option value="ikea">IKEA India</option></select>
            </section>
            {source==='ikea'&&<section><label className="section-title" htmlFor="purpose">Room purpose</label>
              <select id="purpose" value={purpose} disabled={Boolean(busy)} onChange={event=>{
                const next=event.target.value as Purpose
                const preset:Category[]=purposes[next].required
                const requested=categories.flatMap(cat=>Array.from({
                  length:Math.max(Number(preset.includes(cat)),minimumCount(cat)),
                },()=>cat))
                if(requested.length>12) {setError('Unlock furniture before switching to this room purpose.');return}
                const slots=new Set(instanceIds(requested))
                setPurpose(next);setRequired(requested)
                setProductChoices(Object.fromEntries(Object.entries(productChoices).filter(([slot])=>slots.has(slot))))
                setPaired(paired.filter(cat=>requested.filter(kind=>kind===cat).length>1))
              }}>{Object.entries(purposes).map(([key,value])=><option key={key} value={key}>{value.label}</option>)}</select>
            </section>}
            <section><h3>Required furniture</h3><div className="checks">
              {categories.filter(category=>source==='ikea'||['bed','desk','wardrobe'].includes(category)).map(category=>{
                const Icon=icons[category],label=names[category]
                const count=required.filter(kind=>kind===category).length
                return <div className="quantity-row" key={category}>
                  <div className="quantity-main"><Icon size={17}/><span>{label}</span>
                    <div className="step-quantity" aria-label={`${label} quantity`}>
                      <button type="button" disabled={Boolean(busy)||count<=minimumCount(category)} aria-label={`Remove one ${label.toLowerCase()}`} onClick={()=>setQuantity(category,count-1)}>−</button>
                      <output aria-label={`${label} count`}>{count}</output>
                      <button type="button" disabled={Boolean(busy)||required.length>=12} aria-label={`Add one ${label.toLowerCase()}`} onClick={()=>setQuantity(category,count+1)}>+</button>
                    </div>
                  </div>
                  {count>1&&<label className="pair-option"><input type="checkbox" checked={paired.includes(category)} disabled={Boolean(busy)} onChange={event=>{
                    setPaired(event.target.checked?[...paired,category]:paired.filter(kind=>kind!==category))
                  }}/>Side by side</label>}
                </div>
              })}
            </div></section>
          </div>
          <div className="rail-footer"><button className="primary full" disabled={Boolean(busy)||!plan||!validBudget} onClick={()=>void generate()}>{done?<RotateCcw size={16}/>:<Layers3 size={17}/>} {done?'Redesign room':room?'Furnish room':'Confirm & furnish'}</button>
          {!plan&&<button className="text-button fallback" onClick={()=>{beginReview(sample,400);setError('')}}>Use pre-confirmed sample</button>}</div>
        </aside>
        <section className="viewport" aria-label="Room viewport">
          <div className="viewport-header"><div><div className="viewport-title">{view==='3d'?`Furnished ${purposes[purpose].label.toLowerCase()}`:'Room blueprint'}</div><div className="micro">{room?`${(room.width/100).toFixed(2)} × ${(room.height/100).toFixed(2)} m · ${(room.width*room.height/10000).toFixed(1)} m²`:plan?'Review detected geometry':'Sample · rectangular bedroom'}</div></div>
          <div className="view-switch"><button className={view==='plan'?'active':''} onClick={()=>setView('plan')} aria-pressed={view==='plan'}><DraftingCompass size={15}/>Blueprint</button><button disabled={!done} className={view==='3d'?'active':''} onClick={()=>setView('3d')} aria-pressed={view==='3d'}><Box size={15}/>3D</button></div></div>
          {(plan||room)&&<RequestPanel key={source+'|'+plan?.image} base={{budget:validBudget?budget:acceptedBudget,walking,purpose,productChoices,counts:Object.fromEntries(categories.map(cat=>[cat,required.filter(c=>c===cat).length||1])),
            under:(layout?.under??[]).map(([a,b])=>[a.split(':')[0] as Category,b.split(':')[0] as Category]),
            beside:(layout?.adjacent??[]).filter(([a,b])=>a.split(':')[0]!==b.split(':')[0]).map(([a,b])=>[a.split(':')[0] as Category,b.split(':')[0] as Category]),
            sideBySide:paired,furniture:Object.fromEntries(categories.map(cat=>[cat,locked[cat]?'lock':required.includes(cat)?'include':'omit'])) as Request['furniture']}} items={layout?.items??{}} catalogue={source==='ikea'?Object.fromEntries(ikeaProducts):{}} total={layout?.total} walkingArea={layout?.walking_area} busy={Boolean(busy)} apply={generate}/>}
          <div className={`viewport-stage ${view==='3d'?'scene-stage':'blueprint-stage'}`}>
            {view==='3d'&&layout&&room?<div className="scene-wrap"><Suspense fallback={<div className="canvas-fallback">Loading room view</div>}><Scene room={room} layout={layout} catalogue={catalogue} selected={selected} pick={setSelected}/></Suspense></div>:
              <Blueprint review={plan&&!room?{plan,geometry,points,measuring:measure,addPoint:point=>{
                if(point[0]<0||point[1]<0||point[0]>plan.width||point[1]>plan.height) return
                if(points.length===1){setPoints([...points,point]);setMeasure(false)}
                else setPoints([point])
              }}:undefined} design={layout&&room?{room,layout,catalogue,selected,locked:lockedKeys,showRoutes:paths,invalid,pick:setSelected,move}:undefined}/>}
            {layoutProgress?<SearchProgress event={layoutProgress}/>:busy&&<div className={`busy ${busy.startsWith('Analyzing')?'scanning':''}`} role="status"><span/><strong>{busy}</strong></div>}
            {error&&<div className="error" role="alert"><CircleAlert size={18}/><span>{error}</span><button aria-label="Dismiss message" onClick={()=>{setError('');setInvalid(null)}}>×</button></div>}
          </div>
          <div className="viewport-footer">
            <div className="micro"><span className="legend-mark"/>{measure?`Select ${points.length===0?'the first':'the second'} reference point`:view==='3d'?'Drag to orbit · Scroll to zoom':done?'Drag furniture to test a placement':room?'Choose furniture and furnish this room':plan?'Confirmed scale reference':'Analyze a plan to trace its geometry'}</div>
            {done&&<button className={`secondary route-button ${paths?'active':''}`} aria-pressed={paths} onClick={()=>{setPaths(!paths);setView('plan')}}><Footprints size={15}/>Check clearances</button>}
          </div>
        </section>
        <aside className="rail results">
          <div className="rail-head"><Layers3 size={17}/><h2>Design report</h2></div>
          {failedAttempt&&<section className="rail-body cost-estimate" aria-label="Why the last design failed">
            <h3>Why it didn’t furnish</h3>
            <p className="cost-summary">{failedAttempt.summary}</p>
            <p className="micro">{(failedAttempt.room.width/100).toFixed(2)} × {(failedAttempt.room.height/100).toFixed(2)} m · {money(failedAttempt.cap)} cap
              {failedAttempt.diagnostic&&` · ${failedAttempt.diagnostic.seconds}s`}</p>
            {failedAttempt.diagnostic&&failedAttempt.diagnostic.rejected>0&&<>
              <p className="micro">Failed candidate checks: {failedAttempt.diagnostic.rejected}. Most common reasons:</p>
              <ul className="micro">{failedAttempt.diagnostic.reasons.map(({message,count})=><li key={message}>{message} ({count})</li>)}</ul>
            </>}
            {failedAttempt.rules.length>0&&<>
              <h3>Placement rules used</h3>
              <ul className="micro">{failedAttempt.rules.map((rule,index)=><li key={index}>{rule}</li>)}</ul>
            </>}
            {costEstimate&&<>
            <h3>Requested furniture costs</h3>
            <p className="micro">Lowest catalogue prices for these requirements, including locked and selected items. Fit is unverified.</p>
            <dl className="cost-lines">
              {costEstimate.items.map(({slot,sku,price,locked:fixed,selected:chosen})=><div key={slot}>
                <dt>{catalogue[sku]?.name??sku}{fixed?' · Locked':chosen?' · Selected':''}</dt><dd>{money(price)}</dd>
              </div>)}
              <div><dt>Minimum total</dt><dd>{money(costEstimate.total)}</dd></div>
              <div><dt>Budget cap</dt><dd>{money(failedAttempt.cap)}</dd></div>
            </dl>
            {costEstimate.total<=failedAttempt.cap&&<p className="micro">The minimum is within budget. Placement and walking access remain unverified.</p>}
            </>}
          </section>}
          {layout?<div className="rail-body">
            <section className="budget-result">
              <div className="micro">Current layout total</div><div className="total">{money(layout.total)}</div>
              <div className="budget-bar"><span style={{width:Math.min(100,layout.total/Math.max(1,reportBudget)*100)+'%'}}/></div>
              <div className="budget-note">{difference<0?<CircleAlert size={14}/>:<Check size={14}/>}
                {difference===0?'At the budget cap':`${money(Math.abs(difference))} ${difference<0?'over':'under'} ${money(reportBudget)}`}</div>
            </section>
            {alternatives.length>1&&<section><h3>Compare layouts</h3><div className="budget-presets">{alternatives.map((option,i)=><button key={i} disabled={Boolean(busy)||lockedKeys.size>0} className={layout===option?'active':''} onClick={()=>{snapshot();setLayout(option);setSelected(null);setInvalid(null);setError('')}}>Layout {i+1}</button>)}</div></section>}
            <section><h3>Furniture</h3><div className="items">
              {Object.keys(layout.items).map(cat=>{const item=layout.items[cat]!, product=catalogue[item.sku],Icon=icons[product.category];return <div className={`item-row ${selected===cat?'selected':''}`} key={cat}>
              <button className="item-pick" onClick={()=>setSelected(cat)}><Icon size={17}/><span><b>{product.name}</b><small>{money(product.price)}{product.source?' · '+cat:''}</small></span></button>
              <button className={`icon-button lock ${lockedKeys.has(cat)?'active':''}`} disabled={Boolean(busy)} title={lockedKeys.has(cat)?'Unlock '+product.name:'Lock '+product.name} aria-label={lockedKeys.has(cat)?'Unlock '+product.name:'Lock '+product.name} aria-pressed={lockedKeys.has(cat)} onClick={()=>toggleLock(cat)}><LockKeyhole size={15}/></button></div>})}
            </div>{chosenProduct&&<div className="dimensions">{chosenProduct.width} × {chosenProduct.depth} × {chosenProduct.height} cm
              {chosenProduct.url&&<><ProductPhoto key={chosen?.sku} product={chosenProduct}/><span className="catalogue-article">Article {chosen?.sku}</span><a className="product-link" href={chosenProduct.url} target="_blank" rel="noopener noreferrer">View on IKEA India <ExternalLink size={12}/></a></>}
              </div>}</section>
            <section>{layout.walking_area!==undefined&&<div className="walking-report"><Footprints size={15}/> {layout.walking_area.toFixed(2)} m² of reachable walking area
              {undo?.layout.walking_area!==undefined&&Math.abs(layout.walking_area-undo.layout.walking_area)>=.01&&<small>{layout.walking_area>undo.layout.walking_area?'+':''}{(layout.walking_area-undo.layout.walking_area).toFixed(2)} m² vs. previous layout</small>}</div>}
              {layout.decorAdded===0&&<p className="micro">No additional décor fit the available budget and space.</p>}
              <h3>{layout.changes.length?'What changed':'Layout checks'}</h3>
              {layout.changes.length?layout.changes.map((change,index)=><div className="change" key={index}><span>{change.text}</span>{change.saving!==0&&<b>{change.saving>0?`Saves ${money(change.saving)}`:`Adds ${money(-change.saving)}`}</b>}</div>):<div className="validation"><Check size={16}/>Placement and access routes verified</div>}
              {undo&&<button className="text-button undo" disabled={Boolean(busy)} onClick={restore}><RotateCcw size={14}/>Undo redesign</button>}
            </section>
          </div>:source!=='ikea'?<div className="rail-body empty-report"><div className="empty-icon"><Layers3 size={26}/></div><h3>Your layout report</h3><p>Confirm the room and generate a layout to check fit, walking access, and the itemized cost.</p>
          {plan&&<div className="parse-info"><DoorOpen size={17}/><span>{geometry.openings.filter(o=>o.kind==='door').length} door · {geometry.openings.filter(o=>o.kind==='window').length} window detected or marked</span></div>}</div>:null}
          {source==='ikea'&&<details className="rail-body catalogue-browser" open={!layout}>
            <summary>IKEA India furniture</summary>
            <input className="catalogue-search" aria-label="Search IKEA furniture" type="search" placeholder="Search IKEA furniture" value={catalogueQuery} onChange={event=>{
              setCatalogueQuery(event.target.value)
              setCataloguePage(0)
            }}/>
            <select className="catalogue-search" aria-label="Filter IKEA furniture by type" value={catalogueCategory} onChange={event=>{
              setCatalogueCategory(event.target.value as Category|'')
              setCataloguePage(0)
            }}>
              <option value="">All furniture types</option>
              {categories.map(category=><option key={category} value={category}>{names[category]}</option>)}
            </select>
            {matchingProducts.length===0&&<p className="micro">No products match your search.</p>}
            {matchingProducts.length>0&&<div className="catalogue-pagination">
              <span className="micro" role="status">{firstProduct+1}–{firstProduct+visibleProducts.length} of {matchingProducts.length}</span>
              {pageCount>1&&<div className="catalogue-page-controls" role="group" aria-label="Catalogue pages">
                <button type="button" className="secondary" disabled={currentCataloguePage===0} onClick={()=>setCataloguePage(currentCataloguePage-1)}>Prev</button>
                <button type="button" className="secondary" disabled={currentCataloguePage+1>=pageCount} onClick={()=>setCataloguePage(currentCataloguePage+1)}>Next</button>
              </div>}
            </div>}
            <div className="catalogue-cards">{visibleProducts.map(([sku,product])=>{
              const slots=instanceIds(required).filter(slot=>slot.split(':')[0]===product.category)
              const selectedSlots=slots.filter(slot=>productChoices[slot]===sku)
              const available=slots.find(slot=>!locked[slot]&&!productChoices[slot])
              return <article className="catalogue-card" key={sku}>
                <a className="catalogue-preview" href={product.url} target="_blank" rel="noopener noreferrer">
                  <ProductPhoto product={product}/>
                  <span className="catalogue-card-title"><b>{product.name}</b><ExternalLink size={13} aria-hidden="true"/></span>
                  <span className="catalogue-card-details"><strong>{money(product.price)}</strong><small>{product.width} × {product.depth} cm</small></span>
                </a>
                <div className="catalogue-actions">
                  <button className="text-button" disabled={Boolean(busy)||(!available&&required.length>=12)} onClick={()=>{
                    const target=available??instanceIds([...required,product.category]).at(-1)!
                    if(!available) setRequired([...required,product.category])
                    setProductChoices({...productChoices,[target]:sku})
                  }}>{selectedSlots.length?'Add another':'Use in layout'}</button>
                  {selectedSlots.length>0&&<button className="text-button" disabled={Boolean(busy)} onClick={()=>{
                    const remaining={...productChoices}
                    for(const slot of selectedSlots) delete remaining[slot]
                    setProductChoices(remaining)
                  }}>Clear selection ({selectedSlots.length})</button>}
                </div>
              </article>
            })}</div>
          </details>}
          <div className="rail-footer micro">{source==='ikea'?'Prices and photos from IKEA India. Price snapshots: 25–27 Nov 2026. Mattress, delivery, and assembly are extra. 3D models are illustrations.':'Catalogue prices are demo estimates.'}</div>
        </aside>
      </div>
    </main>
  </div>
}

createRoot(document.getElementById('root')!).render(<App/>)
