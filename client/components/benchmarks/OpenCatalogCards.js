import { Button } from '../shared/Button.jsx';
import { Input } from '../shared/Input.jsx';
import React from 'react';
import { localizeCatalogItem, useI18n } from '../../lib/i18n.js';
import { Icon } from '../icons/Icon.js';

const h = React.createElement;
const catalogDesign = {
  'arc-easy': ['atom', 'School science questions with four answer choices.', '基础科学常识四选一测试。'],
  'arc-challenge': ['flask-conical', 'Science questions that require reasoning beyond simple lookup.', '测试科学推理能力的高难度选择题。'],
  'gsm8k': ['calculator', 'Multi-step math word problems graded by mathematical equivalence.', '使用数学等价判定的多步数学应用题。'],
  'truthfulqa-mc1': ['badge-check', 'Questions that expose misconceptions and fabricated answers.', '检查常见误解和事实性错误的选择题。'],
  'cmmlu-zh': ['graduation-cap', 'Chinese questions across five subjects from computing to law.', '覆盖计算机、历史、机器学习、物理和法律的中文选择题。'],
  'ceval-zh': ['languages', 'Chinese academic questions on computer networks and related topics.', '中文计算机网络等学术科目的专业知识测评。'],
  'humaneval-py': ['code-xml', 'Python function completion scored with executable unit tests.', '使用单元测试验证 Python 函数补全结果。'],
};

export function OpenCatalogCards({ catalog, busy, onPull, onCopyAgentFlow }) {
  const { locale, t, isEn } = useI18n();
  const [query, setQuery] = React.useState('');
  if (!Array.isArray(catalog) || catalog.length === 0) return null;
  const q = query.toLowerCase().trim();
  const items = catalog.map((item) => localizeCatalogItem(item, locale)).filter((item) => {
    if (!q) return true;
    const design = catalogDesign[item.id];
    const haystack = [item.id, item.name, item.description, design?.[1], design?.[2]].filter(Boolean).join(' ').toLowerCase();
    return haystack.includes(q);
  });
  const search = isEn?'Search catalog…':'搜索题集目录…';
  return h('section', { className:'ev-library-catalog' },
    h('div',{className:'ev-library-head'},
      h('h3',{className:'ev-card-title'},isEn?'Benchmark catalog':'开源题集目录',
        h('span',{className:'ev-badge neutral'},items.length)),
      h(Input, { type:'search','aria-label':search,placeholder:search,value:query,onChange:e=>setQuery(e.target.value)})),
    !items.length && h('p',{className:'ev-library-empty'},isEn?'No matching benchmarks.':'没有匹配的题集。'),
    h('div',{className:'ev-library-grid'},items.map(item=>{
      const [glyph,en,zh]=catalogDesign[item.id]||['book-open',item.description,item.description];
      return h('article',{key:item.id,className:'ev-card ev-library-dataset'},
        h('div',{className:'ev-library-main'},
          h('span',{className:'ev-library-glyph'},h(Icon,{name:glyph,size:18})),
          h('div',null,h('strong',null,item.name),h('div',{className:'ev-library-count'},t('bm.caseCountBadge',{n:item.defaultCases})))),
        h('p',{title:item.description},isEn?en:zh),
        h('div',{className:'ev-library-actions'},
          h(Button,{icon: 'download',size: 'sm',disabled:busy,onClick:()=>onPull(item.id,item.defaultCases),title:t('catalog.pullBtn')},
            isEn?'Import':'导入'),
          h(Button,{variant: 'plain', className: 'ev-library-copy',onClick:()=>onCopyAgentFlow(item.id,item.defaultCases),title:t('catalog.copyFlowBtn')},
            h(Icon,{name:'copy',size:14}),isEn?'Copy prompt':'复制指令')));
    })));
}
