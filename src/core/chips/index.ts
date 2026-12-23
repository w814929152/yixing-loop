import {powerForPlatform} from '../../contracts.ts'
import type {Behavior, ChipHost, ChipNode, Graph, PowerId, Shot, Slots, Trigger, Vec} from '../../contracts'

const labels:Record<Behavior,string>={
  projectile:'飞行弹丸', beam:'光束', explosion:'爆炸', disc:'能量盘', arc:'电弧', field:'引力场', persistent:'持续存在', direct:'直接命中'
}

const attacks:Record<string,Behavior[]>={
  pulse:['projectile'], scatter:['projectile'], laser:['beam'], blade:['projectile','disc'],
  rocket:['projectile'], arc:['arc'], frost:['projectile'], gravityField:['field'],
}

const baseCosts:Record<string,number>={pulse:4,scatter:8,laser:12,blade:9,rocket:14,arc:12,frost:5,gravityField:14}
const multipliers:Record<string,number>={
  triple:2, track:1.25, split:1.5, blast:1.5, amp:1.25, widen:1.2, focus:1.1,
  reverse:1, ring:2.5, pierce:1.35, bounce:1.25, boomerang:1.3, knockback:1.2,
}
/** 每段最多生效的修饰层数；超出部分在编译时明示（skipped/error）且不收费。 */
const stackCaps:Record<string,{max:number;message:string}>={
  pierce:{max:3,message:'穿透最多叠加 3 层（额外 3 次）'},
  bounce:{max:2,message:'弹射最多叠加 2 层'},
  boomerang:{max:1,message:'回旋重复只生效 1 层'},
  knockback:{max:2,message:'击退最多叠加 2 层（48px）'},
  ring:{max:1,message:'环形散射重复不增加弹数'},
}
export function attackCost(id:string){return baseCosts[id] ?? 0}
export function modifierMultiplier(id:string){
  return multipliers[id.replace(/^__borrowed_(.+)__$/, '$1')] ?? 1
}

export function compileLoadout(slots:Slots, weaponId='spark', _powerId?:PowerId):Graph {
  const powerId=powerForPlatform(weaponId)
  const graph:Graph={weaponId,powerId,castCost:0,shotCosts:[],roots:[],links:[],errors:[],skipped:[]}
  const costs:number[]=[]
  const applied=new Set<number>()
  let chain:ChipNode[]=[]
  const error=(slot:number,message:string)=>graph.errors.push({slot,message})
  const mods:number[]=[]
  let pending:number|undefined

  function behaviors(node:ChipNode){
    const available=new Set<Behavior>(node.chip.provides ?? attacks[node.chip.id] ?? [])
    for(const mod of node.mods)mod.provides?.forEach(b=>available.add(b))
    // 统一 persistent 能力：弹丸 / 能量盘 / 引力场都可持续存在，周期触发依赖它。
    if(available.has('projectile')||available.has('disc')||available.has('field'))available.add('persistent')
    // 直接命中能力：弹丸 / 光束 / 电弧；引力场持续伤害不提供（击退等只作用于直接命中）。
    if(available.has('projectile')||available.has('beam')||available.has('arc'))available.add('direct')
    return available
  }
  function applyMods(node:ChipNode){
    const available=behaviors(node)
    // Providers can follow their consumers in the same group. Cycles without
    // a native capability cannot make an unsupported behavior valid.
    const valid=new Set<number>()
    for(let pass=0;pass<mods.length;pass++){
      const before=valid.size
      for(const i of mods){
        const chip=slots[i]!
        if(chip.requires?.some(b=>!available.has(b)))continue
        valid.add(i)
        chip.provides?.forEach(b=>available.add(b))
      }
      if(before===valid.size)break
    }
    const accepted=new Map<string,number>()
    for(const from of mods){
      const chip=slots[from]!
      if(!valid.has(from)){
        const missing=chip.requires!.filter(b=>!available.has(b)).map(b=>labels[b])
        graph.skipped.push({slot:from,target:node.slot,message:'本段缺少'+missing.join('、')})
        continue
      }
      const cap=stackCaps[chip.id]
      const used=accepted.get(chip.id) ?? 0
      if(cap && used>=cap.max){
        graph.skipped.push({slot:from,target:node.slot,message:cap.message})
        continue
      }
      accepted.set(chip.id,used+1)
      applied.add(from)
      node.mods.push(chip)
      graph.links.push({from,to:node.slot,kind:'mod'})
    }
    // Price each authored attack once, regardless of hit count or loop count.
    if(node.depth===0)costs.push(0)
    costs[costs.length-1]+=node.mods.reduce((cost,m)=>cost*modifierMultiplier(m.id),attackCost(node.chip.id))
  }
  for(let i=0;i<slots.length;i++){
    const chip=slots[i]
    if(!chip)continue
    if(chip.kind==='mod'){mods.push(i);continue}
    const parent=chain[chain.length-1]
    if(chip.kind==='trigger'){
      if(pending!==undefined){
        if(parent)error(pending,'缺少攻击载荷')
        chain=[]
      }
      const missing=chain.length && chip.requires?.find(b=>!behaviors(parent!).has(b))
      if(!chain.length || !chip.trigger || missing){
        error(i,!chain.length?'缺少前置攻击':missing?'本段缺少'+labels[missing]:'未知触发条件')
        chain=[]
      }
      pending=i
      continue
    }
    const link=pending
    pending=undefined
    const loop=chip.kind==='loop'
    if(link!==undefined && !parent){
      error(i,'触发无效，跳过本段')
      continue
    }
    let node:ChipNode|undefined
    if(loop){
      node=chip.target===undefined?chain[0]:chain.find(n=>n.slot===chip.target)
      const detached=link===undefined || mods.some(m=>m>link)
      if(detached || !node){
        error(i,detached?'回流应紧接触发':'缺少本链回流目标')
        if(link!==undefined)error(link,'未连接有效回流')
        chain=[]
        continue
      }
    }else{
      if(link===undefined)chain=[]
      const repeat=chip.id==='refire'
      if((repeat && link===undefined) || chain.length>4){
        error(i,repeat && link===undefined?'再次执行需要前置触发':'嵌套最多四层')
        if(link!==undefined)error(link,'子段超过嵌套上限')
        chain=[]
        continue
      }
      node={weaponId,slot:i,chip:repeat?parent!.chip:chip,mods:[],depth:chain.length}
      applyMods(node)
      chain.push(node)
    }
    if(link===undefined){
      graph.roots.push(node)
    }else{
      parent!.next={on:slots[link]!.trigger!,node,loop}
      graph.links.push({from:parent!.slot,to:link,kind:'trigger'},{from:link,to:i,kind:'payload'})
      if(loop){
        graph.links.push({from:i,to:node.slot,kind:'loop'})
        chain=[]
      }
    }
  }
  if(pending!==undefined && chain.length)error(pending,'缺少攻击载荷或回流')
  for(const i of mods){
    if(applied.has(i))continue
    const reason=graph.skipped.find(v=>v.slot===i)?.message
    error(i,reason ?? '右侧缺少有效攻击芯片')
  }
  graph.skipped=graph.skipped.filter(v=>applied.has(v.slot))
  // Convert once after summing, so fractional modifiers are not rounded per segment.
  graph.shotCosts=costs.map(total=>Math.ceil(total/(powerId==='magazine'?4:1)-1e-9))
  graph.castCost=Math.max(0,...graph.shotCosts)
  if(!graph.roots.length)graph.hint='请装入攻击芯片'
  return graph
}

type Root={id:number;left:number;loops:number;dry:boolean;blocked:boolean;epoch:number;firstWallEmitted:boolean;firstLoopEmitted:boolean}
export function createChipRuntime(host:ChipHost,roomId:number){
  let epoch=0, serial=0, emitSerial=0, now=0
  let activeGraph:Graph|undefined
  let cursor=0
  const DELAY_MS=300
  function nextIndex(graph:Graph){
    return graph===activeGraph ? cursor : 0
  }
  const owners=new WeakMap<Shot,Root>()
  let queue:{due:number;run:()=>void}[]=[]
  type DelayTimer={due:number;root:Root;edge:{on:Trigger;node:ChipNode;loop:boolean};pos:Vec;angle:number}
  let timers:DelayTimer[]=[]
  const hostAlive=()=>host.alive ? host.alive() : true
  function stop(root:Root){
    if(!root.blocked){root.blocked=true;host.overload()}
  }
  function reserve(root:Root|undefined):boolean {
    if(!root || root.blocked || root.epoch!==epoch || !hostAlive())return false
    if(!root.left || host.active()>=2000){stop(root);return false}
    root.left--
    return true
  }
  // 延时触发：每个真实攻击组发出时登记一次 300ms 计时；登记即扣 1 点根预算，另设 512 个待执行的硬上限。
  function scheduleDelay(root:Root,node:ChipNode,pos:Vec,angle:number){
    const edge=node.next
    if(!edge || edge.on!=='delay')return
    if(root.blocked || root.epoch!==epoch || !hostAlive())return
    if(timers.length>=512 || !root.left){stop(root);return}
    root.left--
    timers.push({due:now+DELAY_MS,root,edge,pos:{x:pos.x,y:pos.y},angle})
  }
  // 回流排入后续时间步（间隔 50ms），按当前轮次递增扣费；触发与延时共用。
  function enqueueLoop(root:Root,edge:{on:Trigger;node:ChipNode;loop:boolean},pos:Vec,angle:number,on:Trigger){
    if(root.dry)return
    if(!root.left){stop(root);return}
    root.left--
    const origin={...pos}
    queue.push({due:now+50,run(){
      if(root.epoch!==epoch || root.blocked || root.dry || !hostAlive())return
      if(!root.left || host.active()>=2000){stop(root);return}
      if(host.spend(root.loops+1)){
        root.loops++
        let firstWall=false
        if(on==='wall' && !root.firstWallEmitted){root.firstWallEmitted=true;firstWall=true}
        let firstLoop=false
        if(!root.firstLoopEmitted){root.firstLoopEmitted=true;firstLoop=true}
        emit(root,edge.node,origin,angle,'loop',{via:on,firstWall,firstLoop})
      }else root.dry=true
    }})
  }
  function emit(root:Root,node:ChipNode,pos:Vec,angle:number,originType:Shot['originType'],meta?:{via?:Trigger;firstWall?:boolean;firstLoop?:boolean}){
    const count=node.mods.reduce((n,m)=>n*Math.max(1,Math.floor(m.count||1)),1)
    const emitId=++emitSerial
    for(let index=0;index<count;index++){
      if(!reserve(root))return
      const shot:Shot={rootId:root.id,roomId,node,pos:{...pos},angle,index,count,originType,emitId}
      if(meta?.via)shot.via=meta.via
      if(meta?.firstWall)shot.firstWall=true
      if(meta?.firstLoop)shot.firstLoop=true
      owners.set(shot,root)
      host.spawn(shot)
      scheduleDelay(root,node,pos,angle)
    }
  }
  return {
    // A scatter group can hit the live cap between pellets of one spawn.
    stopAtCapacity(shot:Shot){
      const root=owners.get(shot)
      if(root && root.epoch===epoch)stop(root)
    },
    // Call once immediately before inserting each derived projectile.
    reserveDerived(shot:Shot):boolean {return reserve(owners.get(shot))},
    nextIndex,
    /** 下一次 cast 将建立的根 ID（奇物蓄压资格需在同步激光/电弧结算前绑定到根）。 */
    peekNextRootId(){return serial+1},
    cast(graph:Graph,pos:Vec,angle:number){
      if(!graph.roots.length || !hostAlive())return 0
      const root={id:++serial,left:256,loops:0,dry:false,blocked:false,epoch,firstWallEmitted:false,firstLoopEmitted:false}
      const index=nextIndex(graph)
      activeGraph=graph
      cursor=(index+1)%graph.roots.length
      emit(root,graph.roots[index],pos,angle,'muzzle')
      return root.id
    },
    trigger(shot:Shot,on:Trigger,pos:Vec,angle:number){
      const root=owners.get(shot), edge=shot.node.next
      if(!root || root.epoch!==epoch || root.blocked || !hostAlive() || !edge || edge.on!==on)return
      if(!edge.loop){
        let firstWall=false
        if(on==='wall' && !root.firstWallEmitted){root.firstWallEmitted=true;firstWall=true}
        emit(root,edge.node,pos,angle,'trigger',{via:on,firstWall})
        return
      }
      enqueueLoop(root,edge,pos,angle,on)
    },
    step(dtMs:number){
      now+=dtMs
      if(timers.length){
        const dueTimers=timers
        timers=[]
        for(const timer of dueTimers){
          if(timer.due-now>1e-7){timers.push(timer);continue}
          const root=timer.root
          if(root.epoch!==epoch || root.blocked || !hostAlive())continue
          if(timer.edge.loop)enqueueLoop(root,timer.edge,timer.pos,timer.angle,'delay')
          else emit(root,timer.edge.node,timer.pos,timer.angle,'trigger',{via:'delay'})
        }
      }
      const batch=queue
      queue=[]
      for(const job of batch){
        // 60 Hz 下三步正好 50 ms，容忍累加造成的亚微秒舍入误差。
        if(job.due-now<=1e-7)job.run()
        else queue.push(job)
      }
    },
    /** 调试/验收：尚未执行的延时计时与回流排程数量（停火清理后应为 0）。 */
    pending(){return {timers:timers.length,queue:queue.length}},
    reset(id:number){activeGraph=undefined;epoch++;roomId=id;queue=[];timers=[];now=0}
  }
}
