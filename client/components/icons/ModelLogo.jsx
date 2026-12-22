import React from 'react'
import {ProviderMark} from './ProviderMark.jsx'

export function ModelLogo({model,size=18}){
 const s=`${model?.name ?? ''} ${model?.id ?? ''}`
 const name=/agnes/i.test(s)?'Agnes':/openai|gpt-|\bo[134]\b/i.test(s)?'OpenAI':/gemini|gemma/i.test(s)?'Gemini':
   /anthropic|claude/i.test(s)?'Anthropic':/deepseek/i.test(s)?'DeepSeek':/qwen/i.test(s)?'Qwen':''
 return <ProviderMark name={name} size={size}/>
}
