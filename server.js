// server.js —— 本地独立启动入口（不依赖 Vercel CLI）
// 作用：一条命令 `npm start` 即可在任意装了 Node 的电脑上运行
//       - 访问 /            → 返回 index.html
//       - POST /api/name    → 交给 api/name.js 处理（与 Vercel 上行为一致）

import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join, extname } from 'node:path';
import handler from './api/name.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon',
};

function readBody(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => resolve(data));
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const pathname = url.pathname;

  // 补齐 Vercel 风格的 res 辅助方法，供 api/name.js 复用
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (obj) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(obj));
    return res;
  };

  // 接口路由
  if (pathname === '/api/name') {
    let body = {};
    const raw = await readBody(req);
    if (raw) {
      try { body = JSON.parse(raw); } catch { body = {}; }
    }
    req.body = body;
    try {
      await handler(req, res);
    } catch (e) {
      if (!res.writableEnded) res.status(500).json({ error: e.message });
    }
    return;
  }

  // 静态文件：/ → index.html
  let filePath = pathname === '/' ? join(__dirname, 'index.html') : join(__dirname, pathname);
  try {
    const content = await readFile(filePath);
    res.writeHead(200, { 'Content-Type': MIME[extname(filePath)] || 'application/octet-stream' });
    res.end(content);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 Not Found');
  }
});

server.listen(PORT, () => {
  console.log(`AI 起名平台本地服务已启动：http://localhost:${PORT}`);
});
