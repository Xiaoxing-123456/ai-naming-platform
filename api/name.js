// api/name.js
// AI 起名 · 后端接口（Vercel Serverless Function）
// 特点：1) modelConfigMap 统一配置多模型  2) SSE 流式输出  3) 结果写入 Supabase

import { createClient } from '@supabase/supabase-js';

/* =========================================================
 * 1. 模型配置表 modelConfigMap
 * 只改这里就能切换 / 新增模型，主调用代码完全不用动。
 * 四家平台都提供 OpenAI 兼容接口（/chat/completions），
 * 入参、SSE 分片、鉴权头格式一致，所以能共用一套 fetch。
 * =======================================================*/
const modelConfigMap = {
  doubao: {
    // 火山方舟（豆包）OpenAI 兼容地址：v3 路径
    baseURL: 'https://ark.cn-beijing.volces.com/api/v3',
    apiKey: process.env.ARK_API_KEY || process.env.DOUBAO_API_KEY,
    apiKeyName: 'ARK_API_KEY',
    // 已实测可用：doubao-seed-2-1-lite-260915（也支持填推理接入点 ep-xxxx）
    model: process.env.DOUBAO_MODEL_ID || 'doubao-seed-2-1-lite-260915',
  },
  deepseek: {
    baseURL: 'https://api.deepseek.com/v1',
    apiKey: process.env.DEEPSEEK_API_KEY,
    apiKeyName: 'DEEPSEEK_API_KEY',
    model: 'deepseek-chat',
  },
  qwen: {
    // 通义千问必须走 compatible-mode 兼容地址
    baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    apiKey: process.env.DASHSCOPE_API_KEY,
    apiKeyName: 'DASHSCOPE_API_KEY',
    model: 'qwen-plus',
  },
  kimi: {
    baseURL: 'https://api.moonshot.cn/v1',
    apiKey: process.env.MOONSHOT_API_KEY,
    apiKeyName: 'MOONSHOT_API_KEY',
    model: 'moonshot-v1-8k',
  },
};

/* =========================================================
 * 2. Supabase 客户端（懒加载，避免没配环境变量时直接崩）
 * =======================================================*/
function getSupabase() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  return createClient(url, key);
}

/* =========================================================
 * 3. 提示词
 * =======================================================*/
const SYSTEM_PROMPT =
  '你是一位精通中文文化、寓意考究的起名专家。' +
  '请根据用户的需求，给出 3 组名字，每个名字都要附带简洁、真诚的寓意解释，' +
  '并说明整体风格是否贴合需求。用清晰的分点排版输出，不要输出无关寒暄。';

function buildUserPrompt(requirement) {
  return `起名需求如下：${requirement}\n\n请严格给出 3 组名字，每组包含「名字 + 寓意解释」。`;
}

/* =========================================================
 * 4. 主处理函数
 * =======================================================*/
export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method Not Allowed，请使用 POST' });
    return;
  }

  let body = {};
  try {
    body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
  } catch {
    res.status(400).json({ error: '请求体不是合法的 JSON' });
    return;
  }

  const requirement = String(body.requirement || '').trim();
  const modelKey = String(body.model || 'doubao').trim();

  if (!requirement) {
    res.status(400).json({ error: '请输入起名需求' });
    return;
  }

  const cfg = modelConfigMap[modelKey];
  if (!cfg) {
    res.status(400).json({ error: `不支持的模型：${modelKey}` });
    return;
  }
  if (!cfg.apiKey) {
    res.status(500).json({ error: `模型「${modelKey}」的密钥未配置，请设置环境变量 ${cfg.apiKeyName}` });
    return;
  }

  // 开启 SSE 流式响应
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no'); // 关闭 Nginx/Vercel 缓冲，保证边生成边推送
  if (typeof res.flushHeaders === 'function') res.flushHeaders();

  const send = (obj) => res.write(`data: ${JSON.stringify(obj)}\n\n`);

  // 调用上游模型（统一 OpenAI 兼容格式）
  let upstream;
  try {
    upstream = await fetch(`${cfg.baseURL}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify({
        model: cfg.model,
        stream: true,
        temperature: 0.7,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: buildUserPrompt(requirement) },
        ],
      }),
    });
  } catch (e) {
    send({ error: `调用模型失败：${e.message}` });
    res.end();
    return;
  }

  if (!upstream.ok) {
    let detail = '';
    try {
      detail = await upstream.text();
    } catch {}
    send({ error: `模型返回错误（${upstream.status}）：${detail.slice(0, 300)}` });
    res.end();
    return;
  }

  // 逐块解析上游 SSE，把增量文字转发给前端，同时累积完整文本
  let fullText = '';
  try {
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
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const payload = trimmed.slice(5).trim();
        if (payload === '[DONE]') continue;

        try {
          const json = JSON.parse(payload);
          const delta = json.choices?.[0]?.delta?.content || '';
          if (delta) {
            fullText += delta;
            send({ delta });
          }
        } catch {
          // 忽略无法解析的保活分片
        }
      }
    }
  } catch (e) {
    send({ error: `读取流时出错：${e.message}` });
  }

  // 写入 Supabase 历史记录（写库失败不影响已生成的文字）
  if (fullText.trim()) {
    const supabase = getSupabase();
    if (supabase) {
      try {
        const { error } = await supabase.from('name_history').insert({
          user_requirement: requirement,
          name_result: fullText,
          model_name: modelKey,
        });
        if (error) send({ warn: `历史记录保存失败：${error.message}` });
        else send({ saved: true });
      } catch (e) {
        send({ warn: `历史记录保存异常：${e.message}` });
      }
    } else {
      send({ warn: '未配置 SUPABASE_URL / SUPABASE_ANON_KEY，已跳过历史记录保存' });
    }
  }

  send({ done: true });
  res.end();
}
