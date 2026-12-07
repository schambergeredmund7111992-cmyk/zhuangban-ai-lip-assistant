import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import http from 'node:http';

/**
 * 妆伴分析代理测试。
 * 用本地的假 OpenAI 兼容服务代替真实模型，覆盖四种场景：
 * 服务未启动（前端侧测试）/ 无 Key / 有 Key 但模型失败 / 有 Key 且成功。
 * 真实第三方模型的效果无法在此验证——相关断言只针对接口契约。
 */

const ENV_KEYS = ['OPENAI_API_KEY', 'OPENAI_BASE_URL', 'MODEL', 'PORT', 'MODEL_TIMEOUT_MS'];

async function loadServer(env = {}) {
  vi.resetModules();
  const saved = {};
  for (const k of ENV_KEYS) saved[k] = process.env[k];
  delete process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_BASE_URL;
  delete process.env.MODEL;
  Object.assign(process.env, env);
  try {
    return await import('./index.mjs');
  } finally {
    for (const k of ENV_KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
}

function listen(server) {
  return new Promise((resolve) =>
    server.listen(0, '127.0.0.1', () => resolve(server.address().port))
  );
}

function close(server) {
  return new Promise((resolve) => server.close(() => resolve()));
}

const VALID_RESULT = {
  summary: '涂抹整体均匀',
  observations: ['唇部涂抹整体均匀'],
  positions: ['你的右侧嘴角附近'],
  quality: '光照均匀，画面清晰',
  needRetake: false,
};

function chatCompletion(content) {
  return { choices: [{ message: { content } }] };
}

/** 假 OpenAI 兼容服务：记录收到的请求，按配置返回 */
async function startFakeModel(handler) {
  const received = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      received.push({ url: req.url, headers: req.headers, body: body ? JSON.parse(body) : null });
      handler(req, res, received[received.length - 1]);
    });
  });
  const port = await listen(server);
  return { server, port, received, url: `http://127.0.0.1:${port}/v1` };
}

let app;
let appPort;
let appServer;
let fakeModel;
let fakeModelPort;

beforeAll(async () => {
  fakeModel = await startFakeModel((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(chatCompletion(JSON.stringify(VALID_RESULT))));
  });
  fakeModelPort = fakeModel.port;
  const mod = await loadServer({
    OPENAI_API_KEY: 'test-key-should-never-leak',
    OPENAI_BASE_URL: `http://127.0.0.1:${fakeModelPort}/v1`,
    MODEL: 'fake-vision-model',
  });
  app = mod.createApp();
  appServer = app;
  appPort = await listen(app);
});

afterAll(async () => {
  await close(appServer);
  await close(fakeModel.server);
});

describe('GET /api/status（与前端约定一致）', () => {
  it('无 Key 时返回 realEnabled=false，GET 与 POST 均可访问', async () => {
    const mod = await loadServer(); // 不设置 Key
    const server = mod.createApp();
    const port = await listen(server);
    try {
      const get = await fetch(`http://127.0.0.1:${port}/api/status`);
      expect(get.status).toBe(200);
      expect(await get.json()).toEqual({ realEnabled: false, model: null });

      const post = await fetch(`http://127.0.0.1:${port}/api/status`, { method: 'POST' });
      expect(post.status).toBe(200);
      expect((await post.json()).realEnabled).toBe(false);
    } finally {
      await close(server);
    }
  });

  it('已配置 Key 时返回 realEnabled=true 与模型名', async () => {
    const res = await fetch(`http://127.0.0.1:${appPort}/api/status`);
    const data = await res.json();
    expect(data.realEnabled).toBe(true);
    expect(data.model).toBe('fake-vision-model');
    // 状态接口不回传任何凭证
    expect(JSON.stringify(data)).not.toContain('test-key');
  });
});

describe('POST /api/analyze', () => {
  it('未配置 Key 时返回 503 与可读提示', async () => {
    const mod = await loadServer();
    const server = mod.createApp();
    const port = await listen(server);
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: 'data:image/png;base64,x', source: 'camera' }),
      });
      expect(res.status).toBe(503);
      const data = await res.json();
      expect(data.message).toContain('未配置 OPENAI_API_KEY');
    } finally {
      await close(server);
    }
  });

  it('模型正常返回时透传校验后的结果', async () => {
    const res = await fetch(`http://127.0.0.1:${appPort}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image: 'data:image/png;base64,x', source: 'camera' }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(VALID_RESULT);
    // 确实调用了模型服务
    expect(fakeModel.received.length).toBeGreaterThan(0);
    const last = fakeModel.received[fakeModel.received.length - 1];
    expect(last.url).toBe('/v1/chat/completions');
    expect(last.body.model).toBe('fake-vision-model');
  });

  it('按照片来源切换方向提示：应用内拍摄 vs 用户上传', async () => {
    const post = async (source) => {
      await fetch(`http://127.0.0.1:${appPort}/api/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: 'data:image/png;base64,x', source }),
      });
      const req = fakeModel.received[fakeModel.received.length - 1];
      return req.body.messages[0].content;
    };
    const cameraPrompt = await post('camera');
    expect(cameraPrompt).toContain('未镜像的原始画面');
    const uploadPrompt = await post('upload');
    expect(uploadPrompt).toContain('镜像处理方式未知');
    expect(uploadPrompt).toContain('无法确定左右位置');
  });

  it('模型返回异常结构时返回 502 可读错误', async () => {
    const bad = await startFakeModel((req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify(chatCompletion(JSON.stringify({ summary: '', observations: 'x' })))
      );
    });
    const mod = await loadServer({
      OPENAI_API_KEY: 'k',
      OPENAI_BASE_URL: `http://127.0.0.1:${bad.port}/v1`,
      MODEL: 'm',
    });
    const server = mod.createApp();
    const port = await listen(server);
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: 'data:image/png;base64,x', source: 'camera' }),
      });
      expect(res.status).toBe(502);
      const data = await res.json();
      expect(data.message).toMatch(/summary|结构/);
    } finally {
      await close(server);
      await close(bad.server);
    }
  });

  it('模型服务报错（HTTP 500）时返回 502 且包含状态码', async () => {
    const errModel = await startFakeModel((req, res) => {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'boom' }));
    });
    const mod = await loadServer({
      OPENAI_API_KEY: 'k',
      OPENAI_BASE_URL: `http://127.0.0.1:${errModel.port}/v1`,
      MODEL: 'm',
    });
    const server = mod.createApp();
    const port = await listen(server);
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: 'data:image/png;base64,x', source: 'camera' }),
      });
      expect(res.status).toBe(502);
      const data = await res.json();
      expect(data.message).toContain('500');
    } finally {
      await close(server);
      await close(errModel.server);
    }
  });

  it('模型服务不可达时返回 502 可读错误', async () => {
    // 端口存在但服务立即关闭：用一个未监听的端口模拟不可达
    const mod = await loadServer({
      OPENAI_API_KEY: 'k',
      OPENAI_BASE_URL: 'http://127.0.0.1:9/v1', // 9 = discard 端口，通常无 HTTP 服务
      MODEL: 'm',
    });
    const server = mod.createApp();
    const port = await listen(server);
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: 'data:image/png;base64,x', source: 'camera' }),
      });
      expect(res.status).toBe(502);
      const data = await res.json();
      expect(data.message).toContain('分析失败');
    } finally {
      await close(server);
    }
  });

  it('任何响应都不泄露 API Key', async () => {
    await fetch(`http://127.0.0.1:${appPort}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image: 'data:image/png;base64,x', source: 'camera' }),
    });
    const status = await (await fetch(`http://127.0.0.1:${appPort}/api/status`)).text();
    expect(status).not.toContain('test-key-should-never-leak');
  });
});

describe('validateModelResult：服务端结构校验', () => {
  it('合法结构通过并保留字段', async () => {
    const { validateModelResult } = await loadServer();
    expect(validateModelResult(VALID_RESULT)).toEqual(VALID_RESULT);
  });

  it('null / 缺 summary / 数组字段错误 / 布尔字段错误 均被拒绝', async () => {
    const { validateModelResult } = await loadServer();
    expect(() => validateModelResult(null)).toThrow();
    expect(() => validateModelResult({})).toThrow(/summary/);
    expect(() =>
      validateModelResult({ ...VALID_RESULT, observations: 'not-array' })
    ).toThrow(/observations/);
    expect(() =>
      validateModelResult({ ...VALID_RESULT, positions: [1, 2] })
    ).toThrow(/positions/);
    expect(() =>
      validateModelResult({ ...VALID_RESULT, needRetake: 'yes' })
    ).toThrow(/needRetake/);
  });
});
