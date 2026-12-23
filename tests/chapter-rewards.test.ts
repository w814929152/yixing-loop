import {expect, it} from 'vitest'
import {createRun, rollRewardsForRoom, rerollRewards} from '../src/engine/run'
import {rollRewardOptions} from '../src/core/rewards'

it('首章保留旧种子，后续章节的同号房独立抽取并可复现刷新', () => {
  function draw(chapter: number) {
    const run = createRun(42, chapter)
    run.roomIndex = 2
    return [rollRewardsForRoom(run), rerollRewards(run)]
  }
  expect(draw(1)).toEqual([0,1].map(n => rollRewardOptions(42,2,n)))
  for (const i of [0,1]) {
    expect(new Set([1,2,3].map(ch => JSON.stringify(draw(ch)[i]))).size).toBe(3)
  }
  expect(draw(3)).toEqual(draw(3))
})
