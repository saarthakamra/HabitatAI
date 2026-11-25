import { useRef, useState } from 'react'
import type { PointerEvent, ReactNode } from 'react'
import { Catalogue, Geometry, Item, Layout, Plan, Point, Room, itemSize, names, openingPoints } from './model'

type Review = {plan:Plan; geometry:Geometry; points:Point[]; measuring:boolean; addPoint:(p:Point)=>void}
type Design = {room:Room; layout:Layout; catalogue:Catalogue; selected:string|null; locked:Set<string>; showRoutes:boolean; invalid:Item|null; pick:(c:string)=>void; move:(c:string,item:Item)=>void}

export function Blueprint({review,design}:{review?:Review;design?:Design}) {
  const group=useRef<SVGGElement>(null)
  const drag=useRef<{category:string;item:Item;start:Point;next:Item}|null>(null)
  const [draft,setDraft]=useState<{category:string;item:Item}|null>(null)
  const coordinate=(event:PointerEvent<SVGElement>):Point=>{
    const transform=group.current?.getScreenCTM()
    if(!transform) return [0,0]
    const point=new DOMPoint(event.clientX,event.clientY).matrixTransform(transform.inverse())
    return [point.x,point.y]
  }
  let content:ReactNode
  if(review) {
    const {plan,geometry,points}=review
    const scale=Math.min(680/plan.width,535/plan.height), ox=(820-plan.width*scale)/2, oy=(565-plan.height*scale)/2
    content=<g ref={group} transform={`translate(${ox} ${oy}) scale(${scale})`}>
      <image href={plan.image} width={plan.width} height={plan.height} opacity=".79"/>
      <g transform={`translate(${geometry.x} ${geometry.y})`} className="trace">
        <rect width={geometry.width} height={geometry.height} className="survey-box"/>
        {geometry.openings.map((opening,index)=>{
          const [[a,b],[c,d]]=openingPoints(geometry,opening)
          return <line key={index} x1={a} y1={b} x2={c} y2={d} stroke={opening.kind==='door'?'#278475':'#386cc9'} strokeWidth="8" strokeLinecap="round"/>
        })}
        {[[0,0],[geometry.width,0],[0,geometry.height],[geometry.width,geometry.height]].map(([x,y],i)=><circle key={i} cx={x} cy={y} r="4" fill="#315db3" stroke="white" strokeWidth="1.5"/>)}
      </g>
      {points.length===2&&<line x1={points[0][0]} y1={points[0][1]} x2={points[1][0]} y2={points[1][1]} stroke="#2e5fbd" strokeWidth="3"/>}
      {points.map(([x,y],i)=><g key={i}><circle cx={x} cy={y} r="8" fill="#285cc1" stroke="white" strokeWidth="2"/><text x={x+12} y={y-8} className="plan-label">{i?'B':'A'}</text></g>)}
    </g>
  } else if(design) {
    const {room,layout,catalogue,selected,locked,showRoutes,invalid,pick,move}=design
    const scale=Math.min(600/room.width,420/room.height), ox=(820-room.width*scale)/2, oy=(565-room.height*scale)/2
    content=<g ref={group} transform={`translate(${ox} ${oy}) scale(${scale})`}>
      <rect width={room.width} height={room.height} fill="#fbfaf4" stroke="#31435f" strokeWidth="6"/>
      <rect width={room.width} height={room.height} fill="url(#roomGrid)"/>
      <g fill="none" stroke="#8190a6" strokeWidth="1">
        <path d={`M 0 -10 V -25 H ${room.width} V -10 M -10 0 H -25 V ${room.height} H -10`}/>
      </g>
      <text x={room.width/2} y={-31} textAnchor="middle" className="plan-label">{(room.width/100).toFixed(2)} m</text>
      <text transform={`translate(-32 ${room.height/2}) rotate(-90)`} textAnchor="middle" className="plan-label">{(room.height/100).toFixed(2)} m</text>
      {room.openings.map((opening,index)=>{
        const [[a,b],[c,d]]=openingPoints(room,opening)
        const depth=opening.size
        const swing=opening.wall==='top'?[0,depth]:opening.wall==='bottom'?[0,-depth]:opening.wall==='left'?[depth,0]:[-depth,0]
        return <g key={index}>
          <line x1={a} y1={b} x2={c} y2={d} stroke={opening.kind==='door'?'#fbfaf4':'#6b9cd4'} strokeWidth="7"/>
          {opening.kind==='door'&&<>
            {(showRoutes||invalid)&&<rect x={Math.min(a,c,a+swing[0])} y={Math.min(b,d,b+swing[1])} width={depth} height={depth} fill={invalid?'#e65d4d20':'#325fc514'}/>}
            <path d={`M ${a} ${b} l ${swing.join(' ')} A ${depth} ${depth} 0 0 ${opening.wall==='top'||opening.wall==='right'?0:1} ${c} ${d}`} fill="none" stroke={invalid?'#b3382f':'#65758d'} strokeWidth="1.3"/>
          </>}
        </g>
      })}
      {showRoutes&&Object.entries(layout.routes).map(([key,path])=><polyline key={key} points={path.map(p=>p.join(',')).join(' ')} stroke={key==='desk'?'#3565c5':'#2c8275'} strokeWidth="2.8" strokeDasharray="4 5" strokeLinecap="round" fill="none"/>)}
      {(Object.entries(layout.items) as [string,Item][]).sort((a,b)=>Number(catalogue[b[1].sku].category==='rug')-Number(catalogue[a[1].sku].category==='rug')).map(([cat,original])=>{
        const item=draft?.category===cat?draft.item:original
        const product=catalogue[item.sku]
        const [w,d]=itemSize(item,product)
        const sw=product.width,sd=product.depth
        return <g key={cat} role="button" tabIndex={0} aria-label={product.name} className={locked.has(cat)?'plan-item locked':'plan-item'}
          transform={`translate(${item.x+w/2} ${item.y+d/2}) rotate(${item.rotation})`}
          onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();pick(cat)}}}
          onPointerDown={event=>{
            pick(cat)
            if(locked.has(cat)) return
            event.currentTarget.setPointerCapture(event.pointerId)
            drag.current={category:cat,item,start:coordinate(event),next:item}
          }}
          onPointerMove={event=>{
            const held=drag.current
            if(!held||held.category!==cat) return
            const point=coordinate(event)
            held.next={...held.item,x:Math.round(held.item.x+point[0]-held.start[0]),y:Math.round(held.item.y+point[1]-held.start[1])}
            setDraft({category:cat,item:held.next})
          }}
          onPointerUp={()=>{
            const held=drag.current
            if(held&&(held.next.x!==held.item.x||held.next.y!==held.item.y)) move(cat,held.next)
            drag.current=null
            setDraft(null)
          }} onPointerCancel={()=>{drag.current=null;setDraft(null)}}>
          <rect x={-sw/2} y={-sd/2} width={sw} height={sd} rx="3" fill={product.category==='bed'?'#cedbd0':'#e3d1b8'} stroke={selected===cat?'#285bc3':'#7b8278'} strokeWidth={selected===cat?3:1.3}/>
          {product.category==='bed'?<>
            <path d={`M ${-sw/2+5} ${-sd/2+50} H ${sw/2-5}`} stroke="#87998a"/>
            {[-1,1].map(side=><rect key={side} x={side*sw/4-sw*.19} y={-sd/2+8} width={sw*.38} height="30" rx="5" fill="#f7f4e7" stroke="#a5aaa0"/>)}
          </>:product.category==='desk'?<rect x={-sw*.18} y={-sd*.39} width={sw*.36} height={sd*.33} rx="2" fill="#697779"/>:<line x1="0" x2="0" y1={-sd/2} y2={sd/2} stroke="#a1886f"/>}
          <text transform={`rotate(${-item.rotation})`} dy=".35em" textAnchor="middle" className="furniture-label">{locked.has(cat)?'◆ ':''}{product.source?product.name.split(' ')[0]:names[product.category]}</text>
        </g>
      })}
      {invalid&&(()=>{
        const [w,d]=itemSize(invalid,catalogue[invalid.sku])
        return <rect className="invalid-ghost" x={invalid.x} y={invalid.y} width={w} height={d} fill="#d7514629" stroke="#be3e31" strokeDasharray="5 4" strokeWidth="2"/>
      })()}
    </g>
  }
  return <svg className={review?.measuring?'blueprint measuring':'blueprint'} viewBox="0 0 820 565" aria-label="Bedroom floor plan" onPointerDown={event=>{
    if(review?.measuring) review.addPoint(coordinate(event))
  }}>
    <defs><pattern id="roomGrid" width="10" height="10" patternUnits="userSpaceOnUse"><path d="M 10 0 H 0 V 10" fill="none" stroke="#6b82ac" opacity=".14" strokeWidth=".7"/></pattern></defs>
    {content??<image href="/sample.png" x="101" y="17" width="618" height="535" opacity=".83"/>}
  </svg>
}
