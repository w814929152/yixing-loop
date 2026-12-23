import {expect, it} from 'vitest'
import type {Shot} from '../src/contracts'
import {compileLoadout, createChipRuntime} from '../src/core/chips'
import {slotsOf} from './fixtures'

it('十槽分链计费，末槽命中回流沿原链重放，不挤占下一枪', () => {
  const graph = compileLoadout(slotsOf(
    'track', 'pulse', 'hit', 'laser', 'hit', 'blade',
    'triple', 'scatter', 'hit', 'loop',
  ), 'spin')
  expect(graph.errors).toEqual([])
  expect(graph.shotCosts).toEqual([29, 20])
  expect(graph.links).toContainEqual({from: 9, to: 7, kind: 'loop'})
  const shots: Shot[] = []
  const runtime = createChipRuntime({
    spawn: shot => shots.push(shot), active: () => 0,
    spend: round => round === 1, overload: () => { throw Error('过载') },
  }, 1)
  const pos = {x: 0, y: 0}
  runtime.cast(graph, pos, 0)
  runtime.cast(graph, pos, 0)
  runtime.trigger(shots[1], 'hit', pos, 0)
  runtime.trigger(shots[0], 'hit', pos, 0)
  runtime.trigger(shots[4], 'hit', pos, 0)
  runtime.step(50)
  runtime.cast(graph, pos, 0)
  expect(shots.map(s => s.node.slot)).toEqual([1, 7, 7, 7, 3, 5, 7, 7, 7, 1])
  expect(shots[6].rootId).toBe(shots[1].rootId)
  expect(shots[9].rootId).not.toBe(shots[0].rootId)
})

it('十槽连续四次命中嵌套后仍能轮到独立末槽', () => {
  const graph = compileLoadout(slotsOf(
    'pulse', 'hit', 'scatter', 'hit', 'blade', 'hit', 'pulse', 'hit', 'laser', 'blade',
  ), 'spin')
  expect(graph.errors).toEqual([])
  expect(graph.roots.map(root => root.slot)).toEqual([0, 9])
  expect(graph.shotCosts).toEqual([37, 9])
})
