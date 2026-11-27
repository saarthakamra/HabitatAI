import { useEffect, useRef, useState } from 'react'
import { Camera, RotateCcw } from 'lucide-react'
import type { Opening, Plan, Point, Room, Wall } from './model'
import { openingPoints, walls } from './model'
import { floorMapper, projectDoor } from './photo'

function toPlan(room:Room):Plan {
  const {width,height,openings}=room, margin=45
  const mapWidth=width+margin*2,mapHeight=height+margin*2
  const lines=openings.map(o=>{
    const [[x,y],[u,v]]=openingPoints(room,o)
    return `<path d="M${x} ${y}L${u} ${v}" stroke="#f7f7f7" stroke-width="9"/>`
  }).join('')
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${mapWidth}" height="${mapHeight}"><rect width="100%" height="100%" fill="#f7f7f7"/><g transform="translate(${margin} ${margin})"><rect width="${width}" height="${height}" fill="none" stroke="#444444" stroke-width="5"/>${lines}</g></svg>`
  return {geometry:{...room,x:margin,y:margin},width:mapWidth,height:mapHeight,
    image:'data:image/svg+xml,'+encodeURIComponent(svg),detected:true}
}

export default function PhotoMapper({close,complete}:{close:()=>void;complete:(plan:Plan)=>void}) {
  const dialog=useRef<HTMLDialogElement>(null)
  const picture=useRef<HTMLImageElement>(null)
  const [url,setUrl]=useState('')
  const [corners,setCorners]=useState<Point[]>([])
  const [jambs,setJambs]=useState<Point[]>([])
  const [manual,setManual]=useState(false)
  const [width,setWidth]=useState('')
  const [height,setHeight]=useState('')
  const [wall,setWall]=useState<Wall>('bottom')
  const [start,setStart]=useState('35')
  const [size,setSize]=useState('85')
  const [error,setError]=useState('')
  useEffect(()=>{dialog.current?.showModal()},[])
  useEffect(()=>()=>{if(url) URL.revokeObjectURL(url)},[url])

  function finish() {
    try {
      const w=Number(width), h=Number(height)
      if(!Number.isInteger(w)||!Number.isInteger(h)||Math.min(w,h)<150||Math.max(w,h)>850)
        throw new Error('Enter two measured room dimensions from 150 to 850 cm.')
      const mapper=floorMapper(corners,w,h)
      const room:Room={width:w,height:h,openings:[]}
      let door:Opening
      if(manual) {
        door={kind:'door',wall,start:Number(start),size:Number(size)}
        const horizontal=wall==='top'||wall==='bottom'
        const limit=horizontal?w:h
        if(!Number.isInteger(door.start)||!Number.isInteger(door.size)||door.start<0||door.size<20||
          door.start+door.size>limit||door.size>=(horizontal?h:w))
          throw new Error('Enter a door opening that fits on the selected wall.')
      } else {
        if(jambs.length!==2) throw new Error('Mark both bottom corners of the doorway, or enter the door manually.')
        door=projectDoor(room,[mapper(jambs[0]),mapper(jambs[1])])
      }
      complete(toPlan({...room,openings:[door]}))
    } catch(e) {setError((e as Error).message)}
  }

  return <dialog className="photo-dialog" ref={dialog} onCancel={event=>{event.preventDefault();close()}}>
    <header><div><Camera size={19}/><h2>Map a room photo</h2></div><button className="icon-button" aria-label="Close photo mapper" onClick={close}>×</button></header>
    <div className="photo-body">
      <p>Use a wide photo of one rectangular room. Mark the floor corners and use tape measurements to set the scale.</p>
      <label className="photo-file">Room photo <input type="file" accept="image/jpeg,image/png,image/webp" onChange={event=>{
        const file=event.target.files?.[0]
        if(!file) return
        if(file.size>15_000_000) {setError('Choose a photo smaller than 15 MB.');return}
        setUrl(URL.createObjectURL(file));setCorners([]);setJambs([]);setError('')
      }}/></label>
      {url&&<>
        <div className="photo-instructions">
          {corners.length<4?'Tap the far-left floor corner first, then far-right, near-right, and near-left. Use the wall–floor intersections.':
            manual?'Enter the door’s wall, offset, and opening width below.':
            jambs.length<2?'Tap the two points where the door jambs meet the floor.':'Floor and door marked.'}
          <button className="text-button" onClick={()=>{if(jambs.length)setJambs(jambs.slice(0,-1));else setCorners(corners.slice(0,-1));setError('')}}><RotateCcw size={12}/> Undo point</button>
        </div>
        <div className="photo-image" onPointerDown={event=>{
          const rect=picture.current?.getBoundingClientRect()
          if(!rect?.width||!rect.height) return
          const point:Point=[(event.clientX-rect.left)*1000/rect.width,(event.clientY-rect.top)*1000/rect.height]
          if(corners.length<4)setCorners([...corners,point])
          else if(!manual&&jambs.length<2)setJambs([...jambs,point])
          setError('')
        }}>
          <img ref={picture} src={url} alt="Room photo for marking floor corners" onError={()=>{setUrl('');setError('This image could not be opened. Try a JPG, PNG, or WebP.')}}/>
          <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">
            <polyline points={[...corners,...(corners.length===4?[corners[0]]:[])].map(p=>p.join(',')).join(' ')} stroke="#a6a6a6" strokeWidth="4" fill="none" vectorEffect="non-scaling-stroke"/>
            <polyline points={jambs.map(p=>p.join(',')).join(' ')} stroke="#f4f4f4" strokeWidth="4" strokeDasharray="5 4" fill="none" vectorEffect="non-scaling-stroke"/>
          </svg>
          {[...corners,...jambs].map(([x,y],i)=><b key={i} className={i>=4?'door-point':''} style={{left:x/10+'%',top:y/10+'%'}}>{i<4?i+1:'D'}</b>)}
        </div>
        <div className="photo-fields">
          <label>Width, corner 1 to 2 (cm)<input type="number" min="150" max="850" value={width} onChange={e=>setWidth(e.target.value)}/></label>
          <label>Depth, corner 2 to 3 (cm)<input type="number" min="150" max="850" value={height} onChange={e=>setHeight(e.target.value)}/></label>
        </div>
        <label className="manual-door"><input type="checkbox" checked={manual} onChange={e=>setManual(e.target.checked)}/> Enter door manually</label>
        {manual&&<div className="photo-fields door-fields">
          <label>Wall<select value={wall} onChange={e=>setWall(e.target.value as Wall)}>{walls.map(w=><option key={w}>{w}</option>)}</select></label>
          <label>Offset (cm)<input type="number" value={start} onChange={e=>setStart(e.target.value)}/></label>
          <label>Width (cm)<input type="number" value={size} onChange={e=>setSize(e.target.value)}/></label>
        </div>}
      </>}
      {error&&<p className="photo-error" role="alert">{error}</p>}
    </div>
    <footer><button className="secondary" onClick={close}>Cancel</button><button className="primary" disabled={!url} onClick={finish}>Create blueprint</button></footer>
  </dialog>
}
