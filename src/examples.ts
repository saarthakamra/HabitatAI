import { sample } from './model'
import type { Opening, Plan } from './model'

function example(image:string,width:number,height:number,openings:Opening[]):Plan {
  return {image:`/rooms/${image}.png`,width:900,height:760,detected:true,
    geometry:{x:(900-width)/2,y:(760-height)/2,width,height,openings}}
}

export const examples = [
  {name:'Original bedroom', description:'4.0 × 3.5 m · the original live demo', span:400, plan:sample},
  {name:'The Shoe Box', description:'2.55 × 3.40 m · a genuine squeeze', span:255, plan:example('shoe-box',255,340,[
    {kind:'door',wall:'bottom',start:20,size:75},{kind:'window',wall:'top',start:85,size:95},
  ])},
  {name:'The Bowling Alley', description:'7.90 × 2.90 m · absurdly long', span:790, plan:example('bowling-alley',790,290,[
    {kind:'door',wall:'left',start:185,size:85},{kind:'window',wall:'top',start:460,size:220},
  ])},
  {name:'The Palatial Suite', description:'6.30 × 6.50 m · oversized window wall', span:630, plan:example('palatial-suite',630,650,[
    {kind:'door',wall:'bottom',start:465,size:120},{kind:'window',wall:'top',start:95,size:440},
  ])},
]
