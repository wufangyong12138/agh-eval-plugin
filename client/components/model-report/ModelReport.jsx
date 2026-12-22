import { Button } from '../shared/Button.jsx';
import { DropdownMenu } from '../shared/DropdownMenu.jsx';
import { Input } from '../shared/Input.jsx';
import React from 'react'
import {Icon} from '../icons/Icon.js'
import {CaseSheet} from '../cases/CaseSheet.jsx'
import {useI18n} from '../../lib/i18n.js'
import {wilson95CI} from '../../lib/stats.js'
import {downloadFile} from '../../lib/exports.js'
import {comparisonHTML,comparisonCSV} from '../../lib/modelExport.js'
import {eligible,groupReports,commonSuites,summarize,performanceOf,finite} from '../../lib/modelMetrics.js'
import {ModelLogo} from '../icons/ModelLogo.jsx'
import {ModelBars,Tradeoff,scoreText,timeText,costText} from './ModelCharts.jsx'

// Pull only the selected saved reports. Cache numeric performance fields rather
// than report contents. The main page still boots with one service call.
function useDetails({cache,querySavedReport,report,runs},suites,models) {
 const ids=[...new Set(suites.flatMap(s=>models.map(m=>s.rows.get(m.id)?.runId)).filter(Boolean))]
 const key=JSON.stringify(ids)
 const [revision,refresh]=React.useState(0)
 const [ready,setReady]=React.useState('')
 const [attempted,setAttempted]=React.useState(false)
 React.useEffect(()=>{
   let ignore=false
   const pending=ids.filter(id=>!cache.has(id))
   async function next(){
     while(!ignore&&pending.length){
       const id=pending.shift()
       try{
         const row=(report?.runId===id&&report.candidate)?report:await querySavedReport(id)
         if(!ignore&&row?.candidate)cache.set(id,{candidate:performanceOf(row.candidate),baseline:performanceOf(row.baseline)})
       }catch{ /* A missing report leaves the corresponding metrics unavailable. */ }
     }
   }
   setReady('')
   Promise.all([next(),next(),next()]).then(()=>{if(!ignore){setReady(key);setAttempted(true)}})
   return ()=>{ignore=true}
 },[key,cache,querySavedReport,report,runs,revision])
 const missing=ids.filter(id=>!cache.has(id)).length
 const loading=missing>0&&ready!==key
 return {loading,failed:!loading&&attempted?missing:0,retry:()=>refresh(n=>n+1)}
}

function Picker({name, icon, label, children, disabled, primary, onOpenChange}) {
  return <DropdownMenu label={label} disabled={disabled} actions={name === 'download'}
    className={'mc-picker mc-' + name} buttonVariant={primary ? 'primary' : 'secondary'}
    onOpenChange={onOpenChange} panelClassName="mc-pop"
    trigger={<><Icon name={icon} size={15}/><span>{label}</span><Icon name="chevron-down" size={14}/></>}>
    {children}
  </DropdownMenu>
}

function Method({w,limit}){
 return <div className="mc-notes">
   <b>{w('How to read this report','计算口径')}</b>
   <p>{w(`The report uses the latest eligible result for each model from the ${limit} loaded runs. Full evaluations and smoke checks stay separate. Partial reruns and degraded reports are excluded.`,`使用已加载的 ${limit} 次评测中每个模型的最新合格结果。全量评测与快速评测分开，排除局部重试和降级报告。`)}</p>
   <p>{w('Each shared benchmark has equal weight. Models must share the same snapshot, case set and trial count within a benchmark. Candidate and baseline results both count.','每个共有题集权重相同。各模型需匹配快照、用例集和试验次数。候选与基线均纳入统计。')}</p>
   <p>{w('P50 and P95 average the recorded percentiles across benchmarks. Cost uses recorded USD per 1,000 cases. Missing metrics and zero costs are omitted.','P50、P95 是各题集相应延迟分位数的均值。每千例成本以已记录的美元计价。缺失指标和零成本不显示。')}</p>
   <p>{w('The dashed line connects the best score available at each latency or cost limit. Check the source runs for inference settings before drawing conclusions.','虚线连接不同延迟或成本上限下的最优得分。请先核对原始评测的推理设置。')}</p>
 </div>
}

function ModelDetail({model:m,models,suites,onRun,w,close}){
 return <CaseSheet onClose={close} caseId={m.name}>
   <div className="ev-card-head mc-profile-head">
    <div><ModelLogo model={m} size={28}/><div><h3>{m.name}</h3><span>{m.id}</span></div></div>
    <Button icon="x" size="sm" onClick={close}>{w('Close','关闭')}</Button>
   </div>
   <div className="mc-profile">
    <div className="mc-stats">
    {[[w('Score','得分'),scoreText(m.score)],[w('P50 latency','P50 延迟'),timeText(m.latency)],[w('P95 latency','P95 延迟'),timeText(m.p95)],[w('Cost / 1k cases','每千例成本'),costText(m.cost)]].map(([k,v])=><div key={k}><span>{k}</span><strong>{v}</strong></div>)}
    </div>
    <div className="mc-profile-title"><h3>{w('Score by benchmark','题集得分')}</h3><span><i/>{w('Selected model','当前模型')}<i/>{w('Group mean','组内均值')}</span></div>
    {suites.map((s,i)=>{
      const cell=m.cells[i]
      const avg=models.reduce((sum,x)=>sum+x.cells[i].score,0)/models.length
      const ci=finite(cell.passed)&&s.trials===1?wilson95CI(cell.passed,cell.n):null
      return <section key={s.key} className="mc-profile-suite">
       <div className="mc-profile-title"><strong>{s.name}</strong><b>{scoreText(cell.score)}</b></div>
       <div className="mc-bullet" title={w('Group mean ','组内均值 ')+scoreText(avg)}><i style={{width:100*cell.score+'%'}}/><span style={{left:100*avg+'%'}}/></div>
       <div className="mc-profile-row">
        <span>{w('Group mean ','组内均值 ')}{scoreText(avg)}</span>
        <span>P50 {timeText(cell.latency)}</span><span>P95 {timeText(cell.p95)}</span><span>{costText(cell.cost)} {w('/ 1k cases','/ 千例')}</span>
       </div>
       <div className="mc-profile-row">
         <span>{finite(cell.passed)?w(`${cell.passed} of ${cell.n} passed`,`通过 ${cell.passed} / ${cell.n}`):cell.n+w(' cases',' 个用例')}</span>
         {ci&&<span>{w('Pass rate · 95% Wilson CI','通过率 · 95% Wilson 置信区间')} {scoreText(ci.lo)} – {scoreText(ci.hi)}</span>}
       </div>
       <div className="mc-source">
        <div><span>{cell.role==='candidate'?w('Candidate','候选模型'):w('Baseline','基线模型')} · {cell.runId}</span><small>{s.version}</small></div>
        <Button endIcon="arrow-right" size="sm" onClick={()=>onRun(cell.runId)}>{w('View run','查看评测')}</Button>
       </div>
      </section>
    })}
   </div>
 </CaseSheet>
}

function Matrix({rows,suites,w,detail,onRun,loading}) {
 const [sort,setSort]=React.useState(null)
 const col=(m,id)=>typeof id==='number'?m.cells[id]?.score:m[id]
 const current=sort&&typeof sort.id==='number'&&sort.id>=suites.length?null:sort
 const sorted=current?[...rows].sort((a,b)=>{
   const x=col(a,current.id),y=col(b,current.id)
   if(x==null||y==null)return Number(x==null)-Number(y==null)
   return current.dir*(typeof x==='string'?x.localeCompare(y):x-y)
 }):rows
 function heading(id,label){
   const active=current?.id===id
   return <th key={id} scope="col" aria-sort={active?(current.dir>0?'ascending':'descending'):'none'}>
     <Button variant="plain" onClick={()=>setSort({id,dir:active?-current.dir:id==='score'||typeof id==='number'?-1:1})}><span>{label}</span>
      <Icon name={active?(current.dir>0?'arrow-up':'arrow-down'):'arrow-down-up'} size={12}/></Button>
   </th>
 }
 const tint=score=>({background:`color-mix(in srgb,var(--mc-heat) ${Math.max(4,Math.min(100,Math.round((score-.45)*145)))}%,var(--ev-card))`})
 return <section className="ev-card mc-results">
   <div className="mc-matrix-head"><h3>{w('Benchmark breakdown','题集明细')}</h3>
    <div className="mc-legend"><span>{w('Lower score','低分')}</span>{[.5,.6,.7,.8,.9,1].map(v=><i key={v} style={tint(v)}/>)}<span>{w('Higher score','高分')}</span></div>
   </div>
   <div className="mc-tablewrap" tabIndex={0} role="region" aria-label={w('Benchmark results','题集结果')}>
    <table><thead><tr>
     {heading('name',w('Model','模型'))}
     {heading('score',suites.length>1?w('Avg. score','平均分'):w('Score','得分'))}
     {suites.length>1?suites.map((s,i)=>heading(i,s.name)):heading('n',w('Cases','用例数'))}
     {heading('latency',w('P50 latency','P50 延迟'))}
     {heading('p95',w('P95 latency','P95 延迟'))}
     {heading('cost',w('Cost / 1k','每千例成本'))}
     <th scope="col" aria-label={w('Details','详情')}/>
    </tr></thead><tbody>
    {sorted.map(m=><tr key={m.id}>
     <th scope="row"><Button variant="plain" className="mc-model-name" onClick={()=>detail(m.id)} title={m.id}><ModelLogo model={m} size={19}/><span>{m.name}</span></Button></th>
     <td className="mc-overall">{suites.length>1?scoreText(m.score):<Button variant="plain" className="mc-score" style={tint(m.score)} onClick={()=>onRun(m.cells[0].runId)}>{scoreText(m.score)}</Button>}</td>
     {suites.length>1?m.cells.map((c,i)=><td key={suites[i].key}>
       <Button variant="plain" className="mc-score" style={tint(c.score)} title={w('View run','查看评测')+' · '+c.runId} onClick={()=>onRun(c.runId)}>{scoreText(c.score)}</Button>
     </td>):<td>{m.n}</td>}
     <td>{loading?'…':timeText(m.latency)}</td><td>{loading?'…':timeText(m.p95)}</td><td>{loading?'…':costText(m.cost)}</td>
     <td><Button variant="plain" className="mc-detail-link" aria-label={w('Inspect ','查看 ')+m.name} onClick={()=>detail(m.id)}><Icon name="chevron-right" size={15}/></Button></td>
    </tr>)}
    </tbody></table>
   </div>
   <div className="mc-table-note">{w('Select a model for details or a shaded score to open its run.','选择模型查看详情，或点击带底色的得分查看原始评测。')}</div>
 </section>
}


export function ModelReport(props){
 const {runs,targets,options,setOptions,demo,onRun,onLaunch,cache}=props
 const {isEn}=useI18n()
 const w=(en,zh)=>isEn?en:zh
 const [selected,show]=React.useState('')
 const [method,setMethod]=React.useState(false)
 const [search,find]=React.useState('')
 const {metric='score',axis='latency'}=options
 const update=patch=>setOptions(old=>({...old,...patch}))
 const full=runs.some(r=>eligible(r)&&r.runType!=='smoke')
 const hasSmoke=runs.some(r=>eligible(r)&&r.runType==='smoke')
 const smoke=!full||(hasSmoke&&!!options.smoke)
 const group=React.useMemo(()=>groupReports(runs,targets,smoke),[runs,targets,smoke])
 const selectedModels=group.models.filter(m=>!options.hidden?.includes(m.id))
 const enabled=selectedModels.length?selectedModels:group.models
 const shared=commonSuites(group.suites,enabled)
 const chosen=group.suites.find(s=>s.key===options.suite)
 const specific=chosen??(!shared.length?[...group.suites].sort((a,b)=>enabled.filter(m=>b.rows.has(m.id)).length-enabled.filter(m=>a.rows.has(m.id)).length)[0]:null)
 const suites=specific?[specific]:shared
 const included=specific?enabled.filter(m=>specific.rows.has(m.id)):enabled
 const {loading,failed,retry}=useDetails(props,suites,included)
 const rows=summarize(included,suites,cache,metric)
 const active=rows.find(m=>m.id===selected)
 const reportData={models:rows,suites,demo,smoke,isEn}
 const label=specific?specific.name:enabled.length===1?(suites.length===1?suites[0].name:w('All benchmarks','全部题集')):w('Shared benchmarks','共有题集')
 const toggleModel=id=>{
   const next=enabled.some(m=>m.id===id)?enabled.filter(m=>m.id!==id):enabled.concat(group.models.find(m=>m.id===id))
   if(next.length)update({hidden:group.models.filter(m=>!next.some(n=>n.id===m.id)).map(m=>m.id)})
 }
 const onDetail=id=>show(id)
 if(!group.models.length)return <div className="ev-card mc-empty"><Icon name="chart-column" size={25}/><strong>{w('No completed runs to compare','暂无可比较的评测')}</strong>
  <p>{w('Run the same benchmark on two models to see their scores and response times.','用同一题集评测两个模型，即可比较得分与响应时间。')}</p>
  <Button variant="primary" onClick={onLaunch}>{w('Launch Eval','发起评测')}</Button></div>
 return <section className="mc-panel">
   <div className="mc-report-head">
    <div className="mc-heading">
     <div>{rows.length===1&&<ModelLogo model={rows[0]} size={23}/>}<h2>{rows.length===1?rows[0].name:w('Model comparison','模型对比')}</h2>{demo&&<span className="ev-badge neutral">{w('Sample data','模拟数据')}</span>}</div>
     <div className="mc-summary">
      <span>{rows.length===1?rows[0].n+w(' cases',' 个用例'):rows.length+w(' models',' 个模型')}</span><i/>
      <span>{suites.length}{w(suites.length===1?' benchmark':' benchmarks',' 个题集')}</span><i/>
      <span>{smoke?w('Smoke checks','快速评测'):w('Latest full runs','最新全量评测')}</span>
      <Button variant="plain" className="mc-info" title={w('Methodology','计算口径')} aria-label={w('Methodology','计算口径')} aria-expanded={method} onClick={()=>setMethod(v=>!v)}><Icon name="info" size={15}/></Button>
     </div>
    </div>
    <div className="mc-filters">
     <Picker onOpenChange={()=>find('')} name="models" label={w('Models','模型')+' ('+enabled.length+')'} icon="box">
     {dismiss=><>
       <div className="mc-pop-head"><b>{w('Compare models','选择模型')}</b><Button variant="plain" onClick={()=>update({hidden:[]})}>{w('Select all','全选')}</Button></div>
       <label className="mc-search"><Icon name="search" size={14}/><Input type="search" aria-label={w('Find models','查找模型')} value={search} onChange={e=>find(e.target.value)} placeholder={w('Find models…','搜索模型…')}/></label>
       <div className="mc-options">
        {group.models.filter(m=>(m.name+' '+m.id).toLowerCase().includes(search.toLowerCase().trim())).map(m=>{
          const checked=enabled.some(a=>a.id===m.id)
          return <label key={m.id}>
           <input type="checkbox" checked={checked} disabled={checked&&enabled.length===1} onChange={()=>toggleModel(m.id)}/>
           <ModelLogo model={m} size={17}/><span>{m.name}</span></label>
        })}
        <p className="mc-no-results">{w('No matching models','没有匹配的模型')}</p>
       </div>
       <div className="mc-pop-foot"><span>{enabled.length}{w(' selected',' 个已选')}</span><Button variant="primary" size="sm" onClick={dismiss}>{w('Done','完成')}</Button></div>
     </>}
     </Picker>
     <Picker name="suite" label={label} icon="layers">
      {dismiss=><>
       <div className="mc-pop-head"><b>{w('Benchmarks','题集')}</b>
        {hasSmoke&&full&&<div className="mc-switch">{[false,true].map(value=><Button variant="plain" key={String(value)} aria-pressed={smoke===value} onClick={()=>update({smoke:value,hidden:[],suite:null})}>{value?w('Smoke','快速'):w('Full','全量')}</Button>)}</div>}
       </div>
       <div className="mc-options">
        <Button variant="plain" aria-pressed={!specific} disabled={!shared.length} onClick={()=>{update({suite:null});dismiss()}}>
         <Icon name="layers" size={15}/><div>{enabled.length===1?w('All benchmarks','全部题集'):w('Shared benchmarks','共有题集')}<small>{shared.length}{enabled.length===1?w(' available for this model',' 个可用题集'):w(' shared by all selected models',' 个题集由所选模型共同完成')}</small></div>{!specific&&<Icon name="check" size={15}/>}
        </Button>
        {group.suites.map(s=><Button variant="plain" key={s.key} aria-pressed={specific===s} onClick={()=>{update({suite:s.key});dismiss()}}>
          <Icon name="database" size={15}/><div>{s.name}<small>{s.rows.size}{w(s.rows.size===1?' model':' models',' 个模型')} · {s.n}{w(' cases',' 个用例')} · {s.version.slice(-8)}{s.trials>1?' · ×'+s.trials:''}</small></div>
          {specific===s&&<Icon name="check" size={15}/>}
        </Button>)}
       </div>
      </>}
     </Picker>
     <Picker name="download" icon="download" label={w('Export','导出')} primary disabled={!rows.length||loading}>
      {dismiss=><div className="mc-options">
        <Button variant="plain" role="menuitem" onClick={()=>{downloadFile('model-comparison.html',comparisonHTML(reportData),'text/html;charset=utf-8');dismiss()}}><Icon name="file-text" size={16}/>{w('Chart report','图表报告')}<small>HTML</small></Button>
        <Button variant="plain" role="menuitem" onClick={()=>{downloadFile('model-comparison.csv',comparisonCSV(reportData),'text/csv;charset=utf-8');dismiss()}}><Icon name="table" size={16}/>{w('Comparison data','对比数据')}<small>CSV</small></Button>
      </div>}
     </Picker>
    </div>
   </div>
   {method&&<Method w={w} limit={runs.length}/>}
   {enabled.length>included.length&&<div className="ev-banner info">
    <span>{!shared.length&&!options.suite
      ? w('Selected models have no shared benchmark; showing the benchmark with the most overlap.','所选模型没有共同完成的题集，当前显示覆盖模型最多的题集。')
      : w('Only models with this exact snapshot and case set are shown.','仅展示相同快照、相同用例集的模型。')}</span>
    {(options.suite||options.hidden?.length>0)&&<Button size="sm" onClick={()=>update({suite:null,hidden:[]})}>{w('Reset filters','重置筛选')}</Button>}
   </div>}
   {!!failed&&<div className="ev-banner warn">{w('Some saved performance metrics could not be loaded.','部分性能记录加载失败。')}<Button size="sm" onClick={retry}>{w('Retry','重试')}</Button></div>}
   {smoke&&rows.length!==1&&<div className="ev-banner warn">{w('Smoke checks use small samples. Use full runs for a reliable ranking.','快速评测样本少，正式排名请使用全量评测。')}</div>}
   {rows.length===1&&(smoke||group.models.length===1)&&<div className={'ev-banner '+(smoke?'warn':'info')}>
   <span>{smoke?w('This smoke check covers a small sample. Run a full evaluation before comparing models.','快速评测样本少，请先运行全量评测再比较模型。'):w('Evaluate another model on this snapshot to compare results.','请使用同一快照评测其他模型。')}</span><Button size="sm" onClick={onLaunch}>{w('Launch Eval','发起评测')}</Button></div>}
   {rows.length>0&&<>
    {rows.length===1?<SingleReport m={rows[0]} w={w} suites={suites} detail={onDetail} loading={loading} onRun={onRun}/>:<div className="mc-charts">
     <ModelBars ranked={rows} metric={metric} onMetric={v=>update({metric:v})} w={w} detail={onDetail} loading={loading}/>
     <Tradeoff ranked={rows} axis={axis} onAxis={v=>update({axis:v})} w={w} detail={onDetail} loading={loading}/>
    </div>}
    <Matrix key={JSON.stringify([metric,suites.map(s=>s.key)])} rows={rows} suites={suites} w={w} detail={onDetail} onRun={onRun} loading={loading}/>
   </>}
   {active&&<ModelDetail model={active} models={rows} suites={suites} w={w} close={()=>show('')} onRun={onRun}/>}
 </section>
}


function SingleReport({m,w,suites,detail,loading,onRun}){
 const one=suites.length===1
 const r=m.cells[0]
 const ci=one&&finite(r.passed)&&suites[0].trials===1?wilson95CI(r.passed,r.n):null
 const cap=Math.max(1,...m.cells.flatMap(c=>[c.latency,c.p95].filter(finite)))
 return <div className="mc-charts mc-solo">
  <section className="ev-card mc-chart">
   <div className="mc-chart-head">
    <div><h3>{one?w('Evaluation score','评测得分'):w('Score by benchmark','题集得分')}</h3>
     <p>{one?suites[0].name:w('Higher is better','越高越好')}</p></div>
    <Button endIcon="arrow-up-right" size="sm" onClick={()=>detail(m.id)}>{w('Model details','模型详情')}</Button>
   </div>
   {one?<div className="mc-donut-row">
    <div className="mc-donut">
     <svg viewBox="0 0 128 128" width="100%" height="100%" aria-hidden="true">
      <circle cx="64" cy="64" r="55" fill="none" stroke="var(--ev-track)" strokeWidth="12"/>
      <circle cx="64" cy="64" r="55" fill="none" stroke="var(--ev-accent)" strokeWidth="12" transform="rotate(-90 64 64)" pathLength="100" strokeDasharray={100*m.score+' 100'} strokeLinecap={m.score?'round':'butt'}/>
     </svg>
     <div><b>{scoreText(m.score)}</b><span>{w('Score','得分')}</span></div>
    </div>
    <dl>
     {finite(r.passed)&&<div><dt>{w('Cases passed','通过用例')}</dt><dd>{r.passed} / {r.n}</dd></div>}
     {ci&&<div><dt>{w('Pass rate · 95% Wilson CI','通过率 · 95% Wilson 置信区间')}</dt><dd>{scoreText(ci.lo)} – {scoreText(ci.hi)}</dd></div>}
     <div><dt>{w('Cost per 1,000 cases','每千例成本')}</dt><dd>{loading?'…':finite(m.cost)?costText(m.cost):w('Unreported','未报告')}</dd></div>
    </dl>
   </div>:<div className="mc-solo-list">
    {suites.map((s,i)=><Button variant="plain" key={s.key} onClick={()=>onRun(m.cells[i].runId)}><span>{s.name}<b>{scoreText(m.cells[i].score)}</b></span>
     <div className="mc-bullet"><i style={{width:100*m.cells[i].score+'%'}}/></div></Button>)}
   </div>}
  </section>
  <section className="ev-card mc-chart">
    <div className="mc-chart-head"><div><h3>{w('Response latency','响应延迟')}</h3><p>{w('Time per case · Lower is better','每个用例的耗时 · 越低越好')}</p></div><div className="mc-duo-key"><i/>P50<i/>P95</div></div>
    <div className={'mc-solo-list '+(one?'mc-only':'')}>
    {suites.map((s,i)=><section key={s.key}>
      {!one&&<strong className="mc-sname">{s.name}</strong>}
      {['latency','p95'].map(key=>{
       const value=m.cells[i][key]
       const label=key==='latency'?w('Median · P50','中位数 · P50'):w('95th percentile · P95','第 95 百分位 · P95')
       return <div key={key} className={'mc-percentile '+key}>
        <span>{one?label:key==='latency'?'P50':'P95'}</span>
        <div className="mc-bullet"><i style={{width:(value||0)*100/cap+'%'}}/></div>
        <b>{loading?'…':timeText(value)}</b>
       </div>
      })}
    </section>)}
    </div>
  </section>
 </div>
}

