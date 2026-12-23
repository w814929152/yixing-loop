import {describe, expect, it} from 'vitest'
import {roomCamera, edgeMarker} from '../src/engine/camera'
import {createRoom} from '../src/world'

describe('房间视口', () => {
  const room = createRoom(42, 1, 0)
  const large = {...room, grid: Array.from({length: 24}, () => Array(48).fill(0))}
  it('紧凑房不随玩家抖动，保留上下两像素裁切', () => {
    for (const p of [room.spawn, {x:920,y:505}]) {
      expect(roomCamera(room,p)).toEqual({x:0,y:2,scrolling:false})
    }
  })
  it('大房中心对准玩家，四边不露黑', () => {
    for (const [x,y,sx,sy] of [[48,48,0,2],[1488,48,576,2],[48,720,0,226],[1488,720,576,226],[800,400,320,130]]) {
      expect(roomCamera(large,{x,y})).toEqual({x:sx,y:sy,scrolling:true})
    }
  })
  it('屏外提示跟随真实目标，目标入画后消失', () => {
    const target = {x:1320,y:272}
    expect(edgeMarker({x:0,y:2},target)).toEqual({x:939,y:270,angle:0})
    expect(edgeMarker({x:576,y:226},target)).toBeUndefined()
  })
})
