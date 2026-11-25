import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { ContactShadows, OrbitControls } from '@react-three/drei'
import { useRef } from 'react'
import { Group, MathUtils } from 'three'
import { Catalogue, Item, Layout, Product, Room, itemSize, walls } from './model'

type Vec = [number,number,number]
function Solid({at,size,color,edges=false}:{at:Vec;size:Vec;color:string;edges?:boolean}) {
  return <mesh position={at} castShadow receiveShadow><boxGeometry args={size}/><meshStandardMaterial color={color} roughness={edges?.48:.83}/></mesh>
}
function Furnishing({item,data,active,pick}:{item:Item;data:Product;active:boolean;pick:()=>void}) {
  const g=useRef<Group>(null)
  const [fw,fd]=itemSize(item,data)
  const target:Vec=[(item.x+fw/2)/100,0,(item.y+fd/2)/100]
  const angle=-item.rotation*Math.PI/180
  const initial=useRef({target,angle})
  useFrame((_,dt)=>{
    if(!g.current) return
    g.current.position.x=MathUtils.damp(g.current.position.x,target[0],7,dt)
    g.current.position.z=MathUtils.damp(g.current.position.z,target[2],7,dt)
    g.current.rotation.y=MathUtils.damp(g.current.rotation.y,angle,8,dt)
  })
  const w=data.width/100,d=data.depth/100,h=data.height/100
  const ikea=Boolean(data.source)
  const oak=ikea?'#e4e0d7':item.sku.endsWith('oak')?'#a8744c':'#c4a27f'
  const bed=data.category==='bed', desk=data.category==='desk'
  return <group ref={g} position={initial.current.target} rotation={[0,initial.current.angle,0]} onClick={event=>{event.stopPropagation();pick()}}>
    {active && <Solid at={[0,.012,0]} size={[w+.06,.02,d+.06]} color="#355db4"/>}
    {data.category==='chair'?<>
      <Solid at={[0,.48,0]} size={[w*.74,.085,d*.68]} color="#3b4145"/>
      <Solid at={[0,(h+.5)/2,-d*.29]} size={[w*.72,h-.5,.055]} color="#4d5559"/>
      <Solid at={[0,.25,0]} size={[.075,.43,.075]} color="#303438"/>
      <Solid at={[0,.06,0]} size={[w*.86,.042,.085]} color="#303438"/>
      <Solid at={[0,.06,0]} size={[.085,.042,d*.86]} color="#303438"/>
    </>:data.category==='table'?<>
      <Solid at={[0,h-.026,0]} size={[w,.052,d]} color="#51473f"/>
      {[-1,1].flatMap(x=>[-1,1].map(z=><Solid key={x+':'+z} at={[x*(w/2-.026),h*.46,z*(d/2-.026)]} size={[.04,h-.052,.04]} color="#51473f"/>))}
    </>:data.category==='rug'?<Solid at={[0,.012,0]} size={[w,.024,d]} color="#899eaa"/>:
    data.category==='lamp'?<>
      <mesh position={[0,.035,0]}><cylinderGeometry args={[w*.48,w*.48,.07,24]}/><meshStandardMaterial color="#a78054"/></mesh>
      <Solid at={[0,h*.44,0]} size={[.035,h*.86,.035]} color="#a78054"/>
      <mesh position={[0,h-.13,0]}><cylinderGeometry args={[.135,.185,.26,24]}/><meshStandardMaterial color="#fff4dc"/></mesh>
    </>:data.category==='shelf'?<>
      {[-1,1].map(side=><Solid key={side} at={[side*(w/2-.018),h/2,0]} size={[.036,h,d]} color={oak}/>)}
      {[0,.25,.5,.75,1].map(level=><Solid key={level} at={[0,.018+(h-.036)*level,0]} size={[w,.036,d]} color={oak}/>)}
    </>:bed ? <>
      <Solid at={[0,.17,0]} size={[w,.28,d]} color={oak}/>
      <Solid at={[0,h/2,-d/2+.05]} size={[w,h,.1]} color={ikea?'#c9b8a2':oak}/>
      <Solid at={[0,.41,.02]} size={[w-.06,.23,d-.13]} color="#f4f1e7"/>
      <Solid at={[0,.55,d*.18]} size={[w-.09,.09,d*.54]} color="#779184"/>
      <Solid at={[0,.56,d*.41]} size={[w-.09,.14,d*.085]} color="#4b645a"/>
      {[-1,1].map(side=><Solid key={side} at={[side*w*.23,.58,-d*.29]} size={[w*.4,.13,d*.18]} color="#e0d9c9"/>)}
    </> : desk ? <>
      <Solid at={[0,h-.035,0]} size={[w,.07,d]} color={oak}/>
      {[-1,1].flatMap(x=>[-1,1].map(z=><Solid key={x+':'+z} at={[x*(w/2-.065),h*.47,z*(d/2-.062)]} size={[.065,h-.07,.064]} color={oak}/>))}
      <Solid at={[0,h+.018,-d*.12]} size={[w*.3,.028,d*.44]} color="#3b4650" edges/>
      <Solid at={[0,h+.135,-d*.34]} size={[w*.3,.23,.024]} color="#323d43" edges/>
      <Solid at={[w*.36,h+.04,-d*.26]} size={[.12,.08,.13]} color="#eee7d4"/>
    </> : <>
      <Solid at={[0,h/2,0]} size={[w,h,d-.036]} color={oak}/>
      {[-1,1].map(side=><group key={side}>
        <Solid at={[side*w*.25,h/2,d/2-.016]} size={[w/2-.017,h-.045,.032]} color={ikea?'#eeeae3':side>0?'#bc946f':'#ad825e'}/>
        <Solid at={[side*.051,h*.51,d/2+.009]} size={[.017,.16,.016]} color="#473b30"/>
      </group>)}
    </>}
  </group>
}

function Architecture({room}:{room:Room}) {
  const w=room.width/100,d=room.height/100
  const top='#e6ddcb', base='#d5c5ac'
  return <>
    <Solid at={[w/2,-.09,d/2]} size={[w+.2,.18,d+.2]} color={base}/>
    {Array.from({length:Math.ceil(d/.18)},(_,i)=>{
      const row=Math.min(.18,d-i*.18)
      return <Solid key={i} at={[w/2,-.009,i*.18+row/2]} size={[w,.018,Math.max(.001,row-.004)]} color={['#d0aa82','#d9b68e','#c9a783','#debb92'][i%4]}/>
    })}
    {walls.map(wall=>{
      const horizontal=wall==='top'||wall==='bottom'
      const length=horizontal?w:d
      const near=wall==='bottom'||wall==='right'
      const height=near?.14:2.45
      const offset=wall==='top'||wall==='left' ? -.049 : (horizontal?d:w)+.049
      const segment=(a:number,b:number,bottom:number,tall:number,color:string,key:string)=> b>a && tall>0 && <Solid key={key} at={horizontal?[(a+b)/2,bottom+tall/2,offset]:[offset,bottom+tall/2,(a+b)/2]} size={horizontal?[b-a,tall,.1]:[.1,tall,b-a]} color={color}/>
      const openings=room.openings.filter(o=>o.wall===wall).sort((a,b)=>a.start-b.start)
      let cursor=0
      const parts=openings.map((o,i)=>{
        const a=o.start/100,b=a+o.size/100
        const before=segment(cursor,a,0,height,top,'wall')
        cursor=b
        return <group key={i}>{before}{o.kind==='window' && <>
          {segment(a,b,0,near?.12:.88,top,'sill')}
          {segment(a,b,near?.12:.88,near?.04:.065,'#b3997b','trim')}
          {!near && <>
            {segment(a,b,.945,1.1,'#bbd7de','glass')}
            {segment(a,b,2.045,height-2.045,top,'above')}
            {segment((a+b)/2-.022,(a+b)/2+.022,.94,1.12,'#eee9dc','mullion')}
          </>}
        </>}{o.kind==='door'&&!near&&segment(a,b,2.12,height-2.12,top,'header')}</group>
      })
      return <group key={wall}>{parts}{segment(cursor,length,0,height,top,'tail')}</group>
    })}
  </>
}

function CameraReveal({span}:{span:number}) {
  const {camera,size}=useThree()
  const clock=useRef(0)
  const zoom=useRef(0)
  const reduceMotion=window.matchMedia('(prefers-reduced-motion: reduce)').matches
  useFrame((_,delta)=>{
    if (size.width<1 || size.height<1) return
    if (!zoom.current) {
      zoom.current=Math.min(size.width/(span*1.82),size.height/(span*1.67))
      if ('zoom' in camera) {camera.zoom=zoom.current;camera.updateProjectionMatrix()}
    }
    if (clock.current>=1) return
    clock.current=reduceMotion?1:Math.min(1,clock.current+delta/.9)
    const t=1-(1-clock.current)**3
    camera.position.set(span*1.3*t,span*(2.18-.94*t),span*(.045+1.615*t))
    camera.lookAt(0,.3,0)
  },-2)
  return null
}

export default function Scene({room,layout,catalogue,selected,pick}:{room:Room;layout:Layout;catalogue:Catalogue;selected:string|null;pick:(c:string)=>void}) {
  const w=room.width/100,d=room.height/100, span=Math.max(w,d)
  return <Canvas shadows="percentage" orthographic camera={{position:[span*1.3,span*1.24,span*1.66],zoom:Math.min(112,365/span),near:.01,far:100}} dpr={[1,1.6]} fallback={<div className="canvas-fallback">3D requires WebGL. The Blueprint view remains available.</div>}>
    <CameraReveal span={span}/>
    <ambientLight intensity={1.65}/>
    <directionalLight position={[5,8,4]} intensity={2.2} castShadow shadow-mapSize={[1024,1024]} shadow-camera-left={-7} shadow-camera-right={7} shadow-camera-top={7} shadow-camera-bottom={-7} shadow-normalBias={.025}/>
    <group position={[-w/2,0,-d/2]}>
      <Architecture room={room}/>
      {Object.keys(layout.items).map(cat=> {
        const item=layout.items[cat]!
        return <Furnishing key={cat} item={item} data={catalogue[item.sku]} active={cat===selected} pick={()=>pick(cat)}/>
      })}
    </group>
    <ContactShadows position={[0,-.19,0]} opacity={.38} scale={span*2.7} blur={2.8} far={4}/>
    <OrbitControls target={[0,.3,0]} enablePan={false} minPolarAngle={.15} maxPolarAngle={Math.PI*.47} minZoom={18} maxZoom={156} makeDefault/>
  </Canvas>
}
