// docs/stage1-single-model.js
// 说明：这是「阶段 1」的参考代码——单模型（只接豆包）版，用于先跑通一个模型。
// 跑通后再按 api/name.js 重构为多模型 modelConfigMap 版本（项目最终代码）。
// 使用时把它放到 api/name.js 覆盖即可。

import { createClient } from '@supabase/supabase-js';

const BASE_URL = 'https://ark.cn-beijing.volces.com/api/v1';
const API_KEY = process.env.DOUBAO_API_KEY;
const MODEL = process.env.DOUBAO_MODEL_ID || 'doubao-seed-1-6-250615';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });

  const { requirement } = req.body || {};
  if (!requirement) return res.status(400).json({ error: '请输入起名需求' });
  if (!API_KEY) return res.status(500).json({ error: '未配置 DOUBAO_API_KEY' });

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (res.flushHeaders) res.flushHeaders();

  const send = (o) => res.write(`data: ${JSON.stringify(o)}\n\n`);

  const upstream = await fetch(`${BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${API_KEY}` },
    body: JSON.stringify({
      model: MODEL,
      stream: true,
      messages: [
        { role: 'system', content: '你是起名专家，给出 3 组名字并解释寓意。' },
        { role: 'user', content: `起名需求：${requirement}` },
      ],
    }),
  });

  if (!upstream.ok) {
    send({ error: `模型错误 ${upstream.status}` });
    return res.end();
  }

  let fullText = '';
  const reader = upstream.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    for (const line of lines) {
      const t = line.trim();
      if (!t.startsWith('data:')) continue;
      const p = t.slice(5).trim();
      if (p === '[DONE]') continue;
      try {
        const j = JSON.parse(p);
        const d = j.choices?.[0]?.delta?.content || '';
        if (d) { fullText += d; send({ delta: d }); }
      } catch {}
    }
  }

  try {
    const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY);
    await sb.from('name_history').insert({
      user_requirement: requirement,
      name_result: fullText,
      model_name: 'doubao',
    });
    send({ saved: true });
  } catch (e) {
    send({ warn: '保存失败：' + e.message });
  }

  send({ done: true });
  res.end();
}
