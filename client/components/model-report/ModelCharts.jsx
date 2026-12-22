import { Button } from '../shared/Button.jsx';
import { Dropdown } from '../shared/Dropdown.jsx';
import React from 'react'
import {ModelLogo} from '../icons/ModelLogo.jsx'
import {Icon} from '../icons/Icon.js'
import {finite,frontier} from '../../lib/modelMetrics.js'

export const scoreText=v=>finite(v)?(100*v).toFixed(1)+'%':'—'
export const timeText=v=>!finite(v)?'—':v>=1000?(v/1000).toFixed(2)+'s':Math.round(v)+'ms'
export const costText=v=>!finite(v)?'—':v<.001?'<$0.001':'$'+v.toFixed(v<.1?3:2)
export const format=(k,v)=>k==='score'?scoreText(v):k==='cost'?costText(v):timeText(v)

function metricStep(range,steps=4){
 const ideal=range/steps
 const unit=10**Math.floor(Math.log10(ideal))
 return ( [1,1.25,1.5,2,2.5,3,4,5,6,7.5,8,10].find(t=>t*unit>=ideal) || 10)*unit
}
function tick(k,n){
 const round=v=>Number(v.toPrecision(3))
 if(k==='score')return Math.round(n*100)+'%'
 if(k==='cost')return '$'+round(n)
 return n===0?'0':n>=1000?round(n/1000)+'s':round(n)+'ms'
}
const scale=(v,lo,hi)=>100*(v-lo)/(hi-lo)+'%'
function splitName(name){
 const parts=name.split(' ')
 if(parts.length<2)return name
 const left=parts.shift()
 return <>{left}<br/>{parts.join(' ')}</>
}
function KeyTip({model,w,side}){
 return <span aria-hidden="true" className={'mc-keytip '+side}>
   <b>{model.name}</b>
   <span>{w('Score','得分')}<strong>{scoreText(model.score)}</strong></span>
   <span>{w('P50 latency','P50 延迟')}<strong>{timeText(model.latency)}</strong></span>
   <span>{w('P95 latency','P95 延迟')}<strong>{timeText(model.p95)}</strong></span>
   <span>{w('Cost / 1k cases','每千例成本')}<strong>{costText(model.cost)}</strong></span>
   <small>{w('Open model details','查看模型详情')} →</small>
 </span>
}

export function ModelBars({ranked,metric,onMetric,w,detail,loading}){
 const models=ranked.filter(m=>finite(m[metric]))
 const step=metric==='score'?.25:metricStep(Math.max(.0001,...models.map(m=>m[metric])))
 const max=4*step
 const count=models.length
 const title={score:w('Score','得分'),latency:w('P50 latency','P50 延迟'),p95:w('P95 latency','P95 延迟'),cost:w('Cost / 1k cases','每千例成本')}
 return <section className="ev-card mc-chart">
  <div className="mc-chart-head">
   <div><h3>{w('Model ranking','模型排名')}</h3><p>{metric==='score'?w('Benchmark score · Higher is better','题集得分 · 越高越好'):metric==='cost'?w('USD per 1,000 cases · Lower is better','每千例美元成本 · 越低越好'):w('Response time · Lower is better','响应时间 · 越低越好')}{!loading&&count>0&&count<ranked.length?' · '+count+'/'+ranked.length:''}</p></div>
   <Dropdown className="mc-metric" align="end" aria-label={w('Ranking metric','排名指标')}
     value={metric} onValueChange={onMetric}
     options={Object.entries(title).map(([value, label]) => ({ value, label }))}/>
  </div>
  {!count?<div className="mc-empty">{loading?w('Loading saved metrics…','正在加载记录…'):w('This metric was not recorded. Choose a different metric.','没有该指标记录，请选择其他指标。')}</div>:
  <div className="mc-bar-scroll" role="group" aria-label={title[metric]}>
   <div className="mc-bars" style={{'--mc-min':Math.min(count,30)*62+'px','--mc-y':metric==='score'?'41px':'52px'}}>
    <div className="mc-b-grid" aria-hidden="true">{[0,1,2,3,4].map(v=><div key={v} style={{bottom:25*v+'%'}}><span>{tick(metric,step*v)}</span></div>)}</div>
    <div className="mc-plot-bars">
    {models.map((m,i)=><Button variant="plain" key={m.id} className="mc-column" onClick={()=>detail(m.id)}
      aria-label={m.name+', '+title[metric]+' '+format(metric,m[metric])}
      style={{'--mc-height':scale(m[metric],0,max),'--mc-tone':i===0?'var(--mc-top)':i===1?'var(--mc-next)':'var(--mc-other)'}}>
     <span className="mc-fill"><span className="mc-bar-value">{format(metric,m[metric])}</span></span>
     <span className="mc-lab"><ModelLogo model={m} size={19}/><span>{splitName(m.name)}</span><span className="mc-mobile-name">{m.name}</span></span>
     <KeyTip model={m} w={w} side={count===1?'center':i<count/2?'right':'left'}/>
    </Button>)}
    </div>
   </div>
  </div>}
 </section>
}

function useDimensions(){
 const ref=React.useRef(null)
 const [size,setSize]=React.useState([375,205])
 React.useEffect(()=>{
  const el=ref.current
  if(!el)return
  const resize=()=>setSize([Math.max(el.clientWidth,100),Math.max(el.clientHeight,100)])
  resize()
  const watch=new ResizeObserver(resize)
  watch.observe(el)
  return ()=>watch.disconnect()
 },[])
 return [ref,...size]
}

// Direct labels stay inside the plot. At dense widths the table and keyboard
// focus still expose every model and its values.
function pointLabels(points,width,height) {
 const boxes=points.map(p=>[p.x-12,p.y-12,p.x+12,p.y+12])
 return points.map(p=>{
   const text=p.model.name
   const labelW=Math.min(148,Math.ceil(Array.from(text).reduce((w,l)=>w+(l.charCodeAt(0)>255?12:/[WM]/.test(l)?10:/[. iIl]/.test(l)?3.8:7.3),11)))
   const h=17
   const options=[[16,-8],[-labelW-16,-8],[-labelW/2,-33],[-labelW/2,16],[13,-32],[-labelW-13,-32],[14,15],[-labelW-14,15]]
   if(p.line)options.unshift([Math.max(-p.x,Math.min(width-p.x-labelW,-labelW/2)),p.first?17:-34])
   for(const [left,top] of options){
    const x=p.x+left,y=p.y+top,r=x+labelW,b=y+h
    if(x<0||y< -10||r>width||b>height||boxes.some(([l,t,u,d])=>x<u&&r>l&&y<d&&b>t))continue
    boxes.push([x-2,y-1,r+2,b+1])
    return {...p,label:{left,top,width:labelW}}
   }
   return p
 })
}
function Plot({models,axis,w,detail}){
 const [ref,width,height]=useDimensions()
 const dx=metricStep(Math.max(.0001,...models.map(m=>m[axis]))*1.06)
 const end=dx*4
 const scores=models.map(m=>m.score)
 const lo=Math.max(0,Math.floor((Math.min(...scores)-.04)*10)/10)
 const hi=Math.min(1,Math.ceil((Math.max(...scores)+.04)*10)/10)
 const span=Math.round((hi-lo)*10)
 const steps=span===1?5:span===2?4:span===3?3:span<=6?span:5
 const step=(hi-lo)/steps
 const px=m=>m[axis]/end*width,py=m=>(hi-m.score)/(hi-lo)*height
 const efficient=frontier(models,axis)
 const line=efficient.map(m=>px(m)+','+py(m)).join(' ')
 const points=pointLabels(models.map(m=>({x:px(m),y:py(m),model:m,line:efficient.includes(m),first:m===efficient[0]})),width,height)
 return <div className="mc-scatter">
  <div className="mc-field" ref={ref}>
   <svg width="100%" height="100%" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
    {efficient.length>1&&<polyline points={line} fill="none" stroke="var(--ev-accent)" strokeWidth={1.75} strokeDasharray="5 4" strokeLinejoin="round"/>}
   </svg>
   {Array.from({length:steps+1},(_,i)=><div key={i} aria-hidden="true" className="mc-y-tick" style={{bottom:(100*i/steps)+'%'}}><span>{tick('score',lo+i*step)}</span></div>)}
   {[0,1,2,3,4].map(i=><div key={i} aria-hidden="true" className="mc-x-tick" style={{left:25*i+'%'}}><span>{tick(axis,dx*i)}</span></div>)}
   {points.map(({model:m,x,y,label})=><Button variant="plain" aria-label={m.name+', '+scoreText(m.score)+', '+format(axis,m[axis])}
     key={m.id} className="mc-point" onClick={()=>detail(m.id)}
     style={{left:x-15,top:y-15}}>
      <span className="mc-spot"><ModelLogo model={m} size={17}/></span>
      {label&&<span aria-hidden="true" className="mc-point-name" style={{...label,left:label.left+15,top:label.top+15}}>{m.name}</span>}
      <KeyTip model={m} w={w} side={(x>width*.5?'left':'right')+(y<height*.5?' down':' up')}/>
   </Button>)}
  </div>
  <div className="mc-axis-key">
   <span>{axis==='cost'?w('Cost per 1,000 cases (USD)','每千例成本（美元）'):w('P50 latency','P50 延迟')}</span>
   {efficient.length>1&&<span className="mc-pareto"><i/>{w('Pareto frontier','帕累托前沿')}</span>}
  </div>
 </div>
}
export function Tradeoff({ranked,axis,onAxis,w,detail,loading}){
 const plot=ranked.filter(m=>finite(m[axis]))
 return <section className="ev-card mc-chart">
  <div className="mc-chart-head">
   <div><h3>{axis==='cost'?w('Score vs. cost','得分与成本'):w('Score vs. latency','得分与延迟')}</h3>
   <p>{w('Better toward the upper left','越靠近左上越好')}{!loading&&plot.length&&plot.length<ranked.length?' · '+plot.length+'/'+ranked.length:''}</p></div>
   <div className="mc-switch" role="group" aria-label={w('Horizontal axis','横轴')}>
    {['latency','cost'].map(k=><Button variant="plain" key={k} aria-pressed={k===axis} onClick={()=>onAxis(k)}>{k==='latency'?w('Latency','延迟'):w('Cost','成本')}</Button>)}
   </div>
  </div>
  {plot.length?<Plot models={plot} axis={axis} w={w} detail={detail}/>:<div className="mc-empty"><Icon name="chart-scatter" size={24}/>
   {loading?w('Loading saved metrics…','正在加载记录…'):axis==='cost'?w('No comparable cost was reported. Missing or zero values are omitted.','缺少可比较的成本记录，未报告或为零的成本不显示。'):w('No latency data for this selection.','当前选择没有延迟数据。')}</div>}
 </section>
}

