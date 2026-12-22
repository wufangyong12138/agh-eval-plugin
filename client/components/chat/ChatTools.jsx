import { Button } from '../shared/Button.jsx';
import { Input, TextArea } from '../shared/Input.jsx';
import React from 'react'
import {Icon} from '../icons/Icon.js'
import {copyText} from '../../lib/exports.js'
import {openChatWithPrompt} from '../../lib/chatBridge.js'
import {useI18n} from '../../lib/i18n.js'

const tools=[
 ['get_report','Summarize a report','总结评测报告','Summarize accuracy, 95% confidence, latency and the main caveats for {run}.','总结 {run} 的准确率、95% 置信区间、延迟和主要局限。'],
 ['inspect_failures','Inspect failed cases','查看失败用例','Show five representative failures from {run}, including expected answers and outputs.','从 {run} 选取五个典型失败用例，列出预期答案和实际输出。'],
 ['triage_run','Diagnose failures','诊断失败原因','Group failures in {run} by cause and recommend what to check first.','将 {run} 的失败用例按原因分类，并建议优先检查项。'],
 ['compare_runs','Compare two runs','对比两次评测','Compare {run} with the last comparable run on the same snapshot. Flag any settings that differ.','对比 {run} 与同一快照上的上次可比评测，并指出参数差异。'],
 ['get_leaderboard','Show leaderboard','查看排行榜','Show the full-run leaderboard with sample sizes and confidence intervals. Exclude smoke checks.','列出全量评测的排名、样本量和置信区间，排除快速测试。'],
 ['release_decision','Check release criteria','检查放行条件','Assess {run} against the release criteria and explain each blocking issue.','根据放行条件评估 {run} 并解释每项阻塞原因。'],
 ['export_traces','Export traces','导出追踪记录','Export redacted trace evidence for {run} and summarize the verification levels.','导出 {run} 的脱敏追踪证据并汇总验证等级。'],
 ['submit_review','Submit a review','提交评审','Help me prepare a review for {run}. Ask for my decision and comment before submitting it.','帮我准备 {run} 的评审，提交前先询问我的结论和意见。'],
 ['list_runs','Find recent runs','查看最近评测','List my latest runs, including their model, snapshot, status and score.','列出最近的评测，包括模型、快照、状态和得分。'],
 ['get_memory','Check benchmark history','查看题集历史','Summarize historical performance and unstable cases on the benchmark used in {run}.','汇总 {run} 所用题集的历史表现和不稳定用例。'],
 ['list_assets','List available assets','查看可用资源','List ready models and saved benchmarks with their IDs.','列出就绪模型和已保存题集及其 ID。'],
 ['discover_models','Discover model IDs','发现模型 ID','Help me discover available model IDs for a configured endpoint. Ask which endpoint to use.','请先询问我要使用哪个已配置的端点，然后发现模型 ID。'],
 ['upsert_target','Connect an endpoint','接入模型端点','Help me register an endpoint using a base URL and a saved credential reference. Keep API keys out of chat.','使用服务地址和已保存的凭证引用帮我注册端点，不要在聊天中传递密钥。'],
 ['probe_target','Probe a model','探测模型','Ask me to choose a saved model, then check connectivity and report latency.','让我选择已保存的模型，然后检查连通性和延迟。'],
 ['delete_target','Remove a saved model','移除模型','List the target I want to remove and explain the impact. Wait for my confirmation before deleting.','列出要移除的模型和影响，等待我确认后再删除。'],
 ['recommend_benchmarks','Recommend a suite','推荐题集','Recommend three reasoning benchmarks for my connected models and explain their coverage.','为已连接的模型推荐三个推理题集并说明覆盖范围。'],
 ['pull_open_benchmark','Get a catalog suite','获取公开题集','Help me create a 20-case ARC-Easy snapshot from the catalog.','帮我从公开题库创建包含 20 道题的 ARC-Easy 快照。'],
 ['upload_benchmark','Upload a benchmark','上传题集','Explain the accepted file formats, then help me upload and validate my test cases.','说明支持的文件格式，然后帮助上传并校验我的用例。'],
 ['import_benchmark','Import a suite','导入题集','Ask for the benchmark source, then help me import a reproducible snapshot.','询问题集来源，然后帮我导入可复现的快照。'],
 ['check_contamination','Check for duplicates','检查重复与污染','Audit the selected benchmark for near-duplicate cases and possible contamination.','检查选定题集中的近似重复用例和潜在污染。'],
 ['check_benchmark_env','Check prerequisites','检查运行环境','Check which requirements are missing for my selected benchmark.','检查所选题集的运行环境缺少哪些依赖。'],
 ['deploy_benchmark_env','Prepare the environment','准备运行环境','Show which local dependencies are needed. Wait for my approval before installing anything.','列出所需本地依赖，等待我批准后再安装。'],
 ['run_benchmark','Run a smoke check','运行快速评测','Help me pick a ready model and a saved snapshot, then run six cases and summarize failures.','帮我选择就绪模型和已保存快照，然后运行六个用例并总结失败原因。'],
 ['run_matrix','Evaluate several models','多模型评测','Help me select models and benchmarks. Estimate the requests before launching the matrix.','帮我选择模型和题集，在启动矩阵评测前估算请求数。'],
 ['pairwise_judge','Judge two responses','成对裁判','Help me choose a judge and compare two responses. Show the rubric and explain the result.','帮我选择裁判并比较两个回答，展示评分标准并解释结论。'],
 ['test_grader','Try a grading rule','测试评分器','Test an exact-match grader with a sample response and explain the verdict.','用示例回答测试精确匹配评分器并解释判定。']
].map(([id,en,zh,prompt,cn])=>({id:'eval_'+id,en,zh,prompt,cn}))

export function ChatTools({runId,close,notify}){
 const {isEn,t}=useI18n()
 const w=(en,cn)=>isEn?en:cn
 const [query,setQuery]=React.useState('')
 const [selected,setSelected]=React.useState(tools[0])
 const [copied,setCopied]=React.useState(false)
 const input=React.useRef(null)
 const results=tools.filter(row=>[row.en,row.zh,row.id].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
 const active=results.includes(selected)?selected:results[0]
 const prompt=active?w(active.prompt,active.cn).replace('{run}',runId||w('my most recent run','最近一次评测'))+' ('+active.id+')':''
 React.useEffect(()=>{setCopied(false)},[prompt])
 const copy=async()=>{
   const ok=await copyText(prompt)
   setCopied(ok)
   if(!ok){input.current?.select();notify(w('Use your copy shortcut for the selected prompt.','请用快捷键复制选中的指令。'),'info')}
 }
 const chat=async()=>{
   const res=await openChatWithPrompt(prompt)
   if(res.opened&&res.prefilled){
     notify(w('Opened Chat with your prompt pre-filled.','已打开新对话并填入指令。'),'ok')
   }else if(res.opened&&res.copied){
     notify(w('Opened Chat — prompt copied, paste to send.','已打开新对话并复制指令，直接粘贴发送即可。'),'ok')
   }else{
     notify(w('Choose New conversation in Harness and paste your copied prompt.','请在 AGH 侧栏点击「新对话」，粘贴已复制的指令。'),'info')
   }
 }
 return <section className="ev-assistant-box ev-card">
  <div className="ev-chat-head"><h3 className="ev-card-title">{w('Chat tools','对话工具')}</h3><span className="ev-badge info">{tools.length}</span>
   <Button icon="x" variant="ghost" size="sm" aria-label={t('common.close')} onClick={close} /></div>
  <div className="ev-chat-layout">
   <div className="ev-chat-browse">
    <label><Icon name="search" size={15}/><Input aria-label={w('Find a tool','查找工具')} placeholder={w('Find a tool…','查找工具…')} value={query} onChange={e=>setQuery(e.target.value)}/></label>
    <div className="ev-chat-list">
     {results.map(row=><Button variant="plain" key={row.id} onClick={()=>setSelected(row)} aria-pressed={active===row}>{w(row.en,row.zh)}<Icon name="chevron-right" size={14}/></Button>)}
     {!results.length&&<p role="status">{w('No matching tools','没有匹配的工具')}</p>}
    </div>
   </div>
   {active&&<div className="ev-chat-card">
    <div><strong>{w(active.en,active.zh)}</strong><code>{active.id}</code></div>
    <TextArea ref={input} readOnly aria-label={w('Prompt','对话指令')} value={prompt}/>
    <p>{w('Paste the prompt into a Harness conversation. Keep API keys in Models.','将指令粘贴到 AGH 新对话。请仅在模型页面填写 API Key。')}</p>
    <div><Button icon={copied?'check':'copy'} variant="primary" size="sm" onClick={copy}>{copied?w('Copied','已复制'):w('Copy prompt','复制指令')}</Button>
    <Button icon="message-square-text" size="sm" className="ev-open-chat" onClick={chat}>{t('assistant.openChat')}</Button></div>
   </div>}
  </div>
 </section>
}
