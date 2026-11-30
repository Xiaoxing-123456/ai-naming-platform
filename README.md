# AI 起名平台（多模型 · 流式 · Supabase · Vercel）

一个可直接运行、部署的入门级全栈小项目：用户输入起名需求 → 选择模型 → SSE 流式返回 3 组名字与寓意 → 历史记录写入 Supabase → 部署到 Vercel 公网访问。

技术栈：Node.js（Vercel Serverless Functions）+ 原生 HTML/JS + Supabase + 四家 OpenAI 兼容大模型（豆包 / DeepSeek / 通义千问 / Kimi）。

---

## 目录结构

```
ai-naming-platform/
├── api/
│   └── name.js              # 后端接口：modelConfigMap + SSE 流式 + 入库
├── docs/
│   └── stage1-single-model.js  # 阶段1「单模型」参考代码
├── sql/
│   └── schema.sql           # Supabase 建表 + 权限 SQL
├── index.html               # 前端页面（输入 + 模型下拉框 + 流式显示）
├── .env.example             # 环境变量模板（复制成 .env 使用）
├── .gitignore               # 忽略 .env / node_modules，保护密钥
└── package.json
```

---

## 快速开始

### 1. 安装依赖
```bash
npm install
```

### 2. 配置环境变量
复制模板并填入你自己的密钥：
```bash
cp .env.example .env
```
`.env` 内容示例：
```
SUPABASE_URL=https://你的项目.supabase.co
SUPABASE_ANON_KEY=你的 anon key

DOUBAO_API_KEY=你的火山方舟 Key
DOUBAO_MODEL_ID=doubao-seed-1-6-250615

DEEPSEEK_API_KEY=你的 DeepSeek Key
DASHSCOPE_API_KEY=你的通义千问 Key
MOONSHOT_API_KEY=你的 Kimi Key
```
> 只填你要用的模型即可，未配置密钥的模型在前端选择后会返回友好的报错。

### 3. 建表（Supabase）
登录 Supabase → 打开 **SQL Editor** → 粘贴 `sql/schema.sql` 全文执行。

### 4. 本地运行
```bash
npx vercel dev
```
浏览器打开终端给出的地址（一般是 `http://localhost:3000`），输入需求、选模型、点「生成名字」即可看到流式结果。

---

## 关键设计

### ① 一套代码支持 4 个模型：modelConfigMap
四个平台都提供 OpenAI 兼容接口，请求 URL 结构、`messages` / `stream:true` 入参、SSE 分片、`delta.content`、`Authorization: Bearer` 鉴权完全一致，因此可以把「地址 + 密钥 + 模型名」抽进一张配置表，主调用代码只写一次 `fetch`，循环读配置即可。

| 模型 | baseURL | 备注 |
|---|---|---|
| 豆包（火山方舟） | `https://ark.cn-beijing.volces.com/api/v1` | 模型填接入点 `ep-xxx` 或模型名 |
| DeepSeek | `https://api.deepseek.com/v1` | `deepseek-chat` |
| 通义千问 | `https://dashscope.aliyuncs.com/compatible-mode/v1` | 必须走 compatible-mode |
| Kimi | `https://api.moonshot.cn/v1` | `moonshot-v1-8k` |

### ② SSE 流式输出
后端把上游 SSE 增量 `delta` 转发给前端（`text/event-stream`），前端用 `fetch + ReadableStream` 边收边渲染，用户看到文字逐字出现，无需等待整段生成完。

### ③ 密钥安全
所有密钥只从环境变量读取，`.env` 已在 `.gitignore` 中，不会进入 GitHub；Vercel 后台单独配置同名环境变量。

---

## 部署到 Vercel（公网访问）

1. 确认 `.env` 不会被提交（检查 `.gitignore`）。
2. 推送代码到 GitHub（`main` 分支，不含 `.env`）。
3. 打开 Vercel → **Add New → Project** → 导入该 GitHub 仓库。
4. 在 **Settings → Environment Variables** 中，把 `.env` 里所有变量逐条填进去（Production / Preview 都勾）。
5. **Deploy**，完成后拿到 `https://xxx.vercel.app` 公网地址即可访问。

> 后续改了代码，只要 push 到 GitHub，Vercel 会自动重新部署。

---

## 常见问题

| 现象 | 排查 |
|---|---|
| 返回「密钥未配置」 | 检查对应环境变量名是否与 `api/name.js` 中 `apiKeyName` 一致 |
| 通义千问报错 | 确认地址是 `compatible-mode/v1`，不是普通 `/v1` |
| 看不到历史记录 | 检查 `schema.sql` 是否执行成功、RLS 是否临时关闭 |
| 切换模型报错 | 回该模型官方 curl 文档核对地址、鉴权、模型名 |
| 部署后 500 | 去 Vercel → Deployments → Functions 日志看具体报错 |
