import type { Opening, Point, Room, Wall } from './model'

export function floorMapper(corners:Point[],width:number,height:number) {
  if(corners.length!==4) throw new Error('Mark all four floor corners first.')
  const cross = corners.map(([x,y],i)=>{
    const [bx,by]=corners[(i+1)%4], [cx,cy]=corners[(i+2)%4]
    return (bx-x)*(cy-by)-(by-y)*(cx-bx)
  })
  if(cross.some(n=>Math.abs(n)<1)||cross.some(n=>Math.sign(n)!==Math.sign(cross[0])))
    throw new Error('Mark the corners in order around the floor, without crossing edges.')
  const destinations:Point[]=[[0,0],[width,0],[width,height],[0,height]]
  const matrix=corners.flatMap(([x,y],i)=>{
    const [u,v]=destinations[i]
    return [[x,y,1,0,0,0,-u*x,-u*y,u],[0,0,0,x,y,1,-v*x,-v*y,v]]
  })
  for(let j=0;j<8;j++) {
    let pivot=j
    for(let row=j+1;row<8;row++) if(Math.abs(matrix[row][j])>Math.abs(matrix[pivot][j])) pivot=row
    if(Math.abs(matrix[pivot][j])<1e-9) throw new Error('The marked floor corners are too close together.')
    ;[matrix[j],matrix[pivot]]=[matrix[pivot],matrix[j]]
    const divisor=matrix[j][j]
    matrix[j]=matrix[j].map(n=>n/divisor)
    for(let row=0;row<8;row++) {
      if(row!==j) {
        const factor=matrix[row][j]
        matrix[row]=matrix[row].map((n,k)=>n-factor*matrix[j][k])
      }
    }
  }
  const [a,b,c,d,e,f,g,h]=matrix.map(row=>row[8])
  return ([x,y]:Point):Point=>{
    const z=g*x+h*y+1
    return [(a*x+b*y+c)/z,(d*x+e*y+f)/z]
  }
}

export function projectDoor(room:Room,ends:[Point,Point]):Opening {
  const [[ax,ay],[bx,by]]=ends
  const edges:{wall:Wall; distance:number; positions:Point; limit:number}[]=[
    {wall:'top',distance:Math.abs(ay)+Math.abs(by),positions:[ax,bx],limit:room.width},
    {wall:'bottom',distance:Math.abs(room.height-ay)+Math.abs(room.height-by),positions:[ax,bx],limit:room.width},
    {wall:'left',distance:Math.abs(ax)+Math.abs(bx),positions:[ay,by],limit:room.height},
    {wall:'right',distance:Math.abs(room.width-ax)+Math.abs(room.width-bx),positions:[ay,by],limit:room.height},
  ]
  const edge=edges.sort((a,b)=>a.distance-b.distance)[0]
  if(!Number.isFinite(edge.distance)||edge.distance>80) throw new Error('Mark both door jambs on the same floor edge, or enter the door manually.')
  const start=Math.max(0,Math.round(Math.min(...edge.positions)))
  const end=Math.min(edge.limit,Math.round(Math.max(...edge.positions)))
  if(end-start<20) throw new Error('The marked door opening is too narrow. Mark both jambs or enter it manually.')
  return {kind:'door',wall:edge.wall,start,size:end-start}
}
