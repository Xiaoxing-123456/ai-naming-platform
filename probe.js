// 临时探针：在 Vercel 构建环境内请求线上接口，结果打印到构建日志
const TARGET = 'https://ai-naming-platform-psi.vercel.app/api/name';

(async () => {
  try {
    const res = await fetch(TARGET, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requirement: 'PROBE-20261201 姓徐的男孩，国风简约，寓意大气',
        model: 'doubao',
      }),
    });
    const text = await res.text();
    console.log('PROBE_STATUS=' + res.status);
    console.log('PROBE_LEN=' + text.length);
    console.log('PROBE_HEAD=' + text.slice(0, 220).replace(/\n/g, ' ⏎ '));
    console.log('PROBE_TAIL=' + text.slice(-220).replace(/\n/g, ' ⏎ '));
  } catch (e) {
    console.log('PROBE_ERR=' + (e && e.message));
  }
})();
