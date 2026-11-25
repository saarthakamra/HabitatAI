import { purposes } from './purpose'
import type { Purpose } from './purpose'
import { categories } from './model'
import type { Catalogue, Category, Items } from './model'

export type Request = {budget:number; furniture:Record<Category,'include'|'omit'|'lock'>; walking:boolean; cheaper?:boolean; preserveWalking?:boolean; counts?:Partial<Record<Category,number>>; sideBySide?:Category[]; beside?:[Category,Category][]; under?:[Category,Category][]; purpose?:Purpose; productChoices?:Record<string,string>; decorate?:boolean}

const aliases:Record<Category,RegExp> = {
  bed:/\b(?:beds?|bed frames?|platform bed)\b/,
  desk:/\b(?:desks?|study table|workstation|micke)\b/,
  wardrobe:/\b(?:wardrobes?|cupboard|closet|brimnes)\b/,
  shelf:/\b(?:shelf|shelves|shelving|bookcases?|bookshelves|billy|kallax)\b/,
  lamp:/\b(?:lamps?|lauters)\b/,
  chair:/\b(?:chairs?|renberget|flintan)\b/,
  table:/\b(?:side tables?|bedside tables?|nightstands?|knarrevik|lack)\b/,
  rug:/\b(?:rugs?|carpets?|stoense)\b/,
}

function matchingCategories(text:string):Category[] {
  const cleaned=text.replace(/\bbrimnes\b(?=\s+(?:side|bedside) table)/g,'')
  return categories.filter(category=>aliases[category].test(cleaned))
}

const adjacencyPattern=/\b(?:next to|side[- ]by[- ]side|beside|adjacent to|opposite|against the .* wall)\b/i

function besidePair(clause:string):[Category,Category]|null {
  const parts=clause.toLowerCase().split(/\b(?:next to|beside|adjacent to)\b/)
  if(parts.length!==2||/\b(?:don't|do not|never|avoid|without|remove|skip|omit|no)\b/.test(clause)) return null
  const left=matchingCategories(parts[0])
  const right=matchingCategories(parts[1])
  return left.length===1&&right.length===1&&left[0]!==right[0]?[left[0],right[0]]:null
}

function underPair(clause:string):[Category,Category]|null {
  const parts=clause.split(/\b(?:under|beneath)\b/)
  if(parts.length!==2||!aliases.rug.test(parts[0])||/\b(?:don't|do not|never|avoid|without|remove|skip|omit|no)\b/.test(parts[0])) return null
  const targets=matchingCategories(parts[1]).filter(category=>category!=='rug')
  return targets.length===1?['rug',targets[0]]:null
}

export function unsupportedPlacement(text:string):string|null {
  const phrases=text.toLowerCase().split(/[,.;\n]|\s+and\s+/i)
  if(phrases.some(phrase=>/\b(?:under|beneath)\s+(?:the\s+|a\s+)?[a-z]/.test(phrase)&&
      !/\bunder\s+(?:inr|rs)\b/.test(phrase)&&!underPair(phrase)))
    return 'Under-furniture placement needs a rug and a supported piece of furniture.'
  if(/\b(?:next to|side[- ]by[- ]side|beside|adjacent to|opposite|against the .* wall)\b/i.test(text)&&!text.split(/[,.;\n]|\s+and\s+/i).filter(clause=>adjacencyPattern.test(clause)).every(clause=>readQuantities(clause).sideBySide.length||besidePair(clause)))
    return 'HabitatAI cannot enforce a custom placement relationship yet. You can move furniture in the blueprint after generating a layout.'
  return null
}

export function interpret(text:string,base:Request,items:Items,catalogue:Catalogue={}) {
  const request={...base,furniture:{...base.furniture},counts:{...base.counts},sideBySide:[...(base.sideBySide??[])],beside:[...(base.beside??[])],under:[...(base.under??[])],productChoices:{...base.productChoices}}
  const notes:string[]=[]
  let understood=0
  const cleaned=text.toLowerCase().trim()
  // Keep thousands separators intact while splitting independent requests.
  const clauses=cleaned.split(/\s+and\s+|[.;\n]+(?!\d)|,(?!\d)/).map(s=>s.trim()).filter(Boolean)
  const purposePattern=/\b(student bedroom|home office|guest (?:bed)?room)\b/
  const purpose=cleaned.match(purposePattern)
  if(purpose&&!/\b(?:don't|do not|not)\b/.test(cleaned)) {
    request.purpose=purpose[1]==='student bedroom'?'student':purpose[1]==='home office'?'office':'guest'
    const selected:Category[]=purposes[request.purpose].required
    for(const category of categories)
      if(request.furniture[category]!=='lock') request.furniture[category]=selected.includes(category)?'include':'omit'
  }
  for(const clause of clauses) {
    let known=Boolean(request.purpose&&purposePattern.test(clause))
    if(/\b(?:more decor(?:ation|ations)?|add (?:some )?decor(?:ation|ations)?|decorate (?:it|the room))\b/.test(clause)&&
      !/\b(?:no|not|don't|do not|without)\b/.test(clause)) {
      request.decorate=true
      known=true
    }
    const amount=clause.match(/(?:budget(?:\s+(?:of|to|at|is))?|i can (?:do|spend)|under|within|below|up to|at most|max(?:imum)?|cap(?:\s+(?:of|to|at))?)\s*(?:at\s+)?(?:₹|inr\s*|rs\.?\s*)?(\d[\d,]*(?:\.\d+)?)\s*(k\b|thousand\b|hazaar\b|hazar\b|lakh\b)?/)
      ??clause.match(/(?:₹|\binr\s*|\brs\.?\s*)(\d[\d,]*(?:\.\d+)?)\s*(k\b|thousand\b|hazaar\b|hazar\b|lakh\b)?/)
    if(amount) {
      known=true
      const value=Math.round(Number(amount[1].replaceAll(',',''))*(amount[2]==='lakh'?100000:amount[2]?1000:1))
      if(value>=0&&value<=1000000) request.budget=value
      else notes.push('Enter a budget from ₹0 to ₹10,00,000 in the preview.')
    }
    if(/\b(?:cheaper|lower (?:the )?cost|spend less|less expensive)\b/.test(clause)) {
      request.cheaper=true
      known=true
    }
    if(/\b(?:walking space|walkway|circulation|clearance|room to walk|floor space)\b/.test(clause)) {
      if(/\b(?:without losing|preserve|maintain|same|no less)\b/.test(clause)) request.preserveWalking=true
      else request.walking=!/\b(?:less|disable|ignore|no)\b/.test(clause)
      known=true
    }
    const beneath=underPair(clause)
    if(beneath) {
      for(const cat of beneath) if(request.furniture[cat]==='omit') request.furniture[cat]='include'
      if(!request.under.some(pair=>pair[1]===beneath[1])) request.under.push(beneath)
      known=true
    }
    const pair=besidePair(clause)
    if(pair) {
      for(const cat of pair) if(request.furniture[cat]==='omit') request.furniture[cat]='include'
      if(!request.beside.some(([a,b])=>pair.includes(a)&&pair.includes(b))) request.beside.push(pair)
      known=true
    }
    const quantity=readQuantities(clause)
    for(const category of categories) {
      const count=quantity.counts[category]
      if(count!==undefined) {
        request.counts[category]=count
        if(request.furniture[category]!=='lock') request.furniture[category]='include'
        known=true
      }
    }
    request.sideBySide=[...new Set([...request.sideBySide,...quantity.sideBySide])]
    const verb=clause.match(/\b(keep|lock|preserve|retain|add|include|need|want|use|remove|skip|omit|without|unlock)\b/)
    const named=Object.entries(catalogue).filter(([sku,product])=>{
      const article=sku.replaceAll('.','')
      const family=product.name.split(' ')[0].toLowerCase()
      return (article.length===8&&clause.replaceAll('.','').includes(article))||
        (family.length>3&&clause.split(/[^\p{L}\p{N}]+/u).includes(family))
    })
    const explicit = named.filter(([sku])=>clause.replaceAll('.','').includes(sku.replaceAll('.','')))
    const candidates=explicit.length?explicit:named
    if(candidates.length===1 && verb && ['add','include','need','want','use'].includes(verb[1])) {
      const [sku,product]=candidates[0]
      const cat=product.category
      request.furniture[cat]='include'
      for(let i=1;i<=(quantity.counts[cat]??1);i++)
        request.productChoices[i===1?cat:`${cat}:${i}`]=sku
      known=true
    } else if(candidates.length>1&&verb&&['use','add','include','need','want'].includes(verb[1])&&
              new Set(candidates.map(([,product])=>product.name.split(' ')[0])).size===1) {
      notes.push('Several versions match this product name. Use its article number to select the exact one.')
    }
    const matching=matchingCategories(clause)
    if(!matching.length&&/\bkleppstad\b/.test(clause)) {
      notes.push('KLEPPSTAD can mean the bed frame or wardrobe. Choose the item in the preview.')
      known=true
    }
    if(verb&&matching.length&&!pair&&!beneath) {
      known=true
      for(const category of matching) {
        const action=verb[1]
        if(['keep','lock','preserve','retain'].includes(action)) {
          if(items[category]) request.furniture[category]='lock'
          else notes.push(`There is no ${category} to lock yet. Choose Include to add one.`)
        } else {
          request.furniture[category]=['remove','skip','omit','without'].includes(action)?'omit':'include'
        }
      }
    }
    if(/\b(?:no idea|actually|instead|make that|same as before|where it is|where they are|feels?|without making)\b/.test(clause))
      notes.push(`Review the interpretation of “${clause}”.`)
    if(known) understood++
    else notes.push(`Review “${clause}”. Check this part of the request before applying.`)
  }
  return {request,notes,understood}
}

export function readQuantities(text:string) {
  const counts:Partial<Record<Category,number>>={}
  const sideBySide:Category[]=[]
  const value=text.toLowerCase()
  const numbers:Record<string,number>={one:1,two:2,three:3,four:4,ek:1,do:2,teen:3}
  for(const category of categories) {
    const term=aliases[category].source
    const match=value.match(new RegExp(`\\b(\\d+|one|two|three|four|ek|do|teen)\\s+(?:(?:matching|small|large|identical)\\s+)*${term}`))
    if(!match) continue
    const count=numbers[match[1]]??Number(match[1])
    counts[category]=count
    if(count>1&&/\b(?:next to each other|side[- ]by[- ]side|beside each other|adjacent to each other)\b/.test(value)) sideBySide.push(category)
  }
  return {counts,sideBySide}
}
