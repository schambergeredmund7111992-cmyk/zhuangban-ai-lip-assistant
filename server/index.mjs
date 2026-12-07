/**
 * 妆伴 · 可选的真实分析服务代理
 *
 * 作用：
 *  - API Key 只保存在服务端环境变量中，绝不进入前端代码，也不写入任何日志；
 *  - 前端通过 GET /api/status 探测服务状态（未启动 / 已启动未配置 / 已配置）；
 *    注意："已配置"只说明填了 Key，不等于"已验证可用"——实际可用性在分析时验证；
 *  - POST /api/analyze 把用户照片转发给 OpenAI 兼容的视觉模型，
 *    并用严格的系统提示词约束输出（只描述可观察的涂抹情况，不评价颜值、不打分）；
 *  - 服务端对模型返回做结构校验（validateModelResult），校验失败返回可读错误，
 *    不把模型的随意输出直接透传给前端。
 *
 * 未配置 API Key 时服务照常启动，realEnabled=false，前端真实模式保持禁用。
 *
 * 启动：node server/index.mjs（或 npm run server）
 */
import http from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));

// 轻量 .env 读取（无需额外依赖）
function loadEnv(file) {
  try {
    if (!existsSync(file)) return {};
    const out = {};
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
      if (line.trim().startsWith('#')) continue;
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
    return out;
  } catch {
    return {};
  }
}

const fileEnv = loadEnv(join(__dirname, '..', '.env'));
const env = { ...fileEnv, ...process.env };

const API_KEY = env.OPENAI_API_KEY || '';
const BASE_URL = (env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
const MODEL = env.MODEL || 'gpt-4o-mini';
const PORT = Number(env.PORT || 8787);
const MODEL_TIMEOUT_MS = Number(env.MODEL_TIMEOUT_MS || 45_000);
const realEnabled = API_KEY.length > 0;

const BASE_RULES = `你是"妆伴"的唇部妆容观察助手，服务对象是视障与低视力用户。你的任务只有一个：描述照片中【可观察到的唇部涂抹情况】。

必须遵守的规则：
1. 只描述可观察到的客观情况（涂抹是否均匀、是否越出唇线、光泽、拍摄质量）。不评价颜值、不使用"更好看/更美/显气色"等审美判断。
2. 不输出任何分数、百分比、准确率或没有依据的精确数值。
3. 不做医疗、健康方面的诊断或建议。
4. 无法确定的信息就写"无法确定"，绝对不要猜测。
5. 如果照片中看不到唇部、或画面过于模糊、光照过暗导致无法可靠观察：summary 写"无法判断"，observations 说明原因（如"画面过暗"或"未观察到唇部"），needRetake 设为 true。不要编造观察结果。`;

const CAMERA_RULES = `6. 位置描述：这张照片由应用内前置摄像头拍摄，保存的是未镜像的原始画面，视角如同他人正对着看用户，因此照片左侧对应用户的右侧面部、照片右侧对应用户的左侧面部。请统一换算为"用户的左侧/右侧"来描述。`;

const UPLOAD_RULES = `6. 位置描述：这张照片由用户上传，拍摄设备与镜像处理方式未知，你无法可靠推断照片是否镜像。因此不要给出左右方向判断；如果观察到的现象涉及位置，请在 positions 中写"上传照片方向未知，无法确定左右位置"。`;

const OUTPUT_SPEC = `

输出必须是严格的 JSON（不要 markdown 代码块），结构如下：
{
  "summary": "一句话概括观察结果；无法判断时写明原因",
  "observations": ["观察到的涂抹情况，逐条列出；无法判断时说明原因"],
  "positions": ["涉及的位置说明；无法确定方向时必须明确写出，不要猜测"],
  "quality": "拍摄质量（光照、清晰度）的一句话描述",
  "needRetake": false
}`;

function buildSystemPrompt(source) {
  const directionRule = source === 'upload' ? UPLOAD_RULES : CAMERA_RULES;
  return `${BASE_RULES}\n${directionRule}\n${OUTPUT_SPEC}`;
}

/** 校验模型返回的结构；不合法时抛出可读错误（对应 HTTP 502） */
export function validateModelResult(parsed) {
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('模型返回的不是对象');
  }
  const { summary, observations, positions, quality, needRetake } = parsed;
  if (typeof summary !== 'string' || summary.trim() === '') {
    throw new Error('模型返回缺少有效的 summary 字段');
  }
  for (const [key, value] of [
    ['observations', observations],
    ['positions', positions],
  ]) {
    if (!Array.isArray(value) || value.some((x) => typeof x !== 'string')) {
      throw new Error(`模型返回的 ${key} 不是字符串数组`);
    }
  }
  if (typeof quality !== 'string' || quality.trim() === '') {
    throw new Error('模型返回缺少有效的 quality 字段');
  }
  if (typeof needRetake !== 'boolean') {
    throw new Error('模型返回的 needRetake 不是布尔值');
  }
  return {
    summary: summary.trim(),
    observations,
    positions,
    quality: quality.trim(),
    needRetake,
  };
}

function send(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  });
  res.end(data);
}

function readBody(req, limitBytes = 20 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limitBytes) {
        reject(new Error('请求体过大'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/** 从模型返回文本中提取 JSON */
function extractJson(text) {
  const cleaned = text
    .replace(/^```(?:json)?/m, '')
    .replace(/```$/m, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1) throw new Error('模型未返回 JSON 格式的内容');
  return JSON.parse(cleaned.slice(start, end + 1));
}

async function callVisionModel(dataUrl, source) {
  const resp = await fetch(`${BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${API_KEY}`,
    },
    signal: AbortSignal.timeout(MODEL_TIMEOUT_MS),
    body: JSON.stringify({
      model: MODEL,
      temperature: 0,
      max_tokens: 800,
      messages: [
        { role: 'system', content: buildSystemPrompt(source) },
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: '请按要求以 JSON 描述这张唇部照片中可观察到的涂抹情况。',
            },
            { type: 'image_url', image_url: { url: dataUrl } },
          ],
        },
      ],
    }),
  });
  if (!resp.ok) {
    // 只回传状态码与截断的说明，不包含任何凭证信息
    const detail = await resp.text().catch(() => '');
    throw new Error(
      `模型服务返回 ${resp.status}${detail ? `：${detail.slice(0, 200)}` : ''}`
    );
  }
  const data = await resp.json();
  const content = data?.choices?.[0]?.message?.content;
  if (!content) throw new Error('模型未返回内容');
  return validateModelResult(extractJson(content));
}

/** 创建 HTTP 服务（导出以便测试；直接运行时才会监听端口） */
export function createApp() {
  return http.createServer(async (req, res) => {
    const url = (req.url ?? '').split('?')[0];

    if (req.method === 'OPTIONS') {
      send(res, 204, {});
      return;
    }

    // 统一约定：GET /api/status（同时兼容 POST，便于老脚本调试）
    if (url === '/api/status' && (req.method === 'GET' || req.method === 'POST')) {
      send(res, 200, { realEnabled, model: realEnabled ? MODEL : null });
      return;
    }

    if (req.method === 'POST' && url === '/api/analyze') {
      if (!realEnabled) {
        send(res, 503, {
          message:
            '分析服务已启动，但未配置 OPENAI_API_KEY，真实分析不可用。请参考 .env.example 配置后重启服务。',
        });
        return;
      }
      let body;
      try {
        body = JSON.parse(await readBody(req));
      } catch {
        send(res, 400, { message: '请求体不是合法的 JSON' });
        return;
      }
      if (!body.image || typeof body.image !== 'string') {
        send(res, 400, { message: '缺少 image 字段' });
        return;
      }
      const source = body.source === 'upload' ? 'upload' : 'camera';
      try {
        const result = await callVisionModel(body.image, source);
        send(res, 200, result);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const friendly = message.includes('Timeout') || message.includes('abort')
          ? `模型服务响应超时（${MODEL_TIMEOUT_MS / 1000} 秒），请稍后重试`
          : `分析失败：${message}`;
        send(res, 502, { message: friendly });
      }
      return;
    }

    send(res, 404, { message: 'Not Found' });
  });
}

function isMainModule() {
  try {
    return (
      Boolean(process.argv[1]) &&
      import.meta.url === pathToFileURL(process.argv[1]).href
    );
  } catch {
    return false;
  }
}

if (isMainModule()) {
  createApp().listen(PORT, () => {
    console.log(`[妆伴] 分析代理已启动: http://localhost:${PORT}`);
    console.log(
      `[妆伴] 真实分析模式: ${realEnabled ? `已配置（模型 ${MODEL}，实际可用性在首次分析时验证）` : '未配置（缺少 OPENAI_API_KEY，仅演示模式可用）'}`
    );
  });
}
