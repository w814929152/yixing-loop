import {it,expect} from 'vitest'
import {createRoom} from '../src/world'
import {TILE_SIZE} from '../src/world/templates'

it('首章相邻房不重复，后两章连续三间使用不同模板',()=>{
 for(const seed of [0,1,42,777,20261221]){
   const recent:string[]=[]
   for(const [ch,n] of [[1,12],[2,14],[3,16]]){
     for(let i=0;i<n;i++){
       const room=createRoom(seed,ch,i)
       expect(ch===1 ? recent.slice(-1) : recent,seed+' '+ch+'-'+i).not.toContain(room.templateId)
       recent.push(room.templateId)
       if(recent.length>2)recent.shift()
     }
   }
 }
})

it('运输场封其中一路时，另一路仍连通两个出口',()=>{
 const room=createRoom(42,2,3)
 expect(room.templateId).toBe('forge_transport')
 const cell=(p:{x:number;y:number})=>[Math.floor(p.x/TILE_SIZE),Math.floor(p.y/TILE_SIZE)]
 for(const north of [true,false]){
   const q=[cell(room.spawn)]
   const visited=new Set<string>()
   for(const [x,y] of q){
     if(visited.has(x+','+y)||room.grid[y]?.[x]!==0)continue
     if(x===15 && (north ? y>=10 : y<10))continue
     visited.add(x+','+y)
     q.push([x+1,y],[x-1,y],[x,y-1],[x,y+1])
   }
   for (const door of room.exits) expect(visited.has(cell(door).join(','))).toBe(true)
 }
})
