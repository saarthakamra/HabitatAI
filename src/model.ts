export type Category = 'bed' | 'desk' | 'wardrobe' | 'shelf' | 'lamp' | 'rug' | 'chair' | 'table'
export type Wall = 'top' | 'right' | 'bottom' | 'left'
export type Point = [number, number]
export type Opening = {kind:'door'|'window'; wall:Wall; start:number; size:number}
export type Room = {width:number; height:number; openings:Opening[]}
export type Geometry = Room & {x:number; y:number}
export type Product = {category:Category; name:string; width:number; depth:number; height:number; price:number; source?:string; url?:string; imageUrl?:string|null}
export type Catalogue = Record<string,Product>
export type Item = {sku:string; x:number; y:number; rotation:0|90|180|270}
export type Items = Partial<Record<string,Item>>
export type Routes = Record<string,Point[]>
export type Layout = {items:Items; total:number; routes:Routes; walking_area?:number; decorAdded?:number; adjacent?:[string,string][]; under?:[string,string][]; changes:{category:string;text:string;saving:number}[]}
export type Plan = {geometry:Geometry; width:number; height:number; image:string; detected:boolean}
export const categories: Category[] = ['bed','desk','wardrobe','shelf','lamp','rug','chair','table']
export const names = {bed:'Bed', desk:'Study desk', wardrobe:'Wardrobe', shelf:'Shelving', lamp:'Floor lamp', rug:'Rug', chair:'Chair', table:'Side table'}
export const walls: Wall[] = ['top','right','bottom','left']
export const money = (value:number) => '₹' + value.toLocaleString('en-IN')
export const sampleGeometry:Geometry = {x:100,y:85,width:480,height:420,openings:[
  {kind:'door',wall:'bottom',start:42,size:108},{kind:'window',wall:'top',start:160,size:108},
]}
export const sample:Plan = {geometry:sampleGeometry,width:680,height:590,image:'/sample.png',detected:true}
export function openingPoints(room:Room, o:Opening): [Point,Point] {
  const a=o.start, b=a+o.size
  if(o.wall==='top') return [[a,0],[b,0]]
  if(o.wall==='bottom') return [[a,room.height],[b,room.height]]
  if(o.wall==='left') return [[0,a],[0,b]]
  return [[room.width,a],[room.width,b]]
}
export function itemSize(item:Item, data:Product):Point {
  return item.rotation%180 ? [data.depth,data.width] : [data.width,data.depth]
}
export async function api<T>(name:string, data?:FormData|object):Promise<T> {
  const response = await fetch('/api/'+name, data && {
    method:'POST',body:data instanceof FormData ? data : JSON.stringify(data),
    headers:data instanceof FormData ? undefined : {'Content-Type':'application/json'},
  })
  const result = await response.json()
  if(!response.ok) throw new Error(typeof result.detail==='string'?result.detail:result.detail?.[0]?.msg || 'The studio could not complete this action.')
  return result
}

export type LayoutProgress = {
  stage:'budget'|'options'|'search'|'decor'|'report'
  elapsed:number
  searchLimit:number
}

export async function streamLayout<T>(data:object, onProgress:(event:LayoutProgress)=>void):Promise<T> {
  const response=await fetch('/api/layouts/progress',{
    method:'POST',
    body:JSON.stringify(data),
    headers:{'Content-Type':'application/json'},
  })
  if(!response.ok) {
    const result=await response.json()
    throw new Error(typeof result.detail==='string'?result.detail:result.detail?.[0]?.msg||'Could not start the layout search.')
  }
  if(!response.body) throw new Error('The browser could not open the layout progress stream.')
  const reader=response.body.pipeThrough(new TextDecoderStream()).getReader()
  let pending=''
  try {
    for(;;) {
      const {value,done}=await reader.read()
      if(done) break
      const lines=(pending+value).split('\n')
      pending=lines.pop()??''
      for(const line of lines) {
        if(!line) continue
        const event=JSON.parse(line) as LayoutProgress|{result:T}|{error:string}
        if('error' in event) throw new Error(event.error)
        if('result' in event) return event.result
        onProgress(event)
      }
    }
    throw new Error('The connection closed before the search returned a result. Please try again.')
  } finally {
    await reader.cancel().catch(()=>{})
    reader.releaseLock()
  }
}

export function instanceIds(required: Category[]): string[] {
  const counts: Partial<Record<Category,number>> = {}
  return required.map(category=>{
    const count=(counts[category]??0)+1
    counts[category]=count
    return count===1?category:`${category}:${count}`
  })
}
