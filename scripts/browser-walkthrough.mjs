/**
 * 浏览器实测脚本（演示验收用，不参与单元测试）：
 * 用 playwright-core 驱动 agent-browser 安装的 Chrome，走完关键流程：
 * 首页 → 选目标口红 → 故意确认另一支（不一致提示）→ 重新确认 →
 * 拍摄准备（模拟摄像头失败与重试入口）→ 分步助手（暂停/恢复/跳过）→
 * 妆后复核（真实模式禁用态 + 演示模式免责）→ 完成页 → 结束清空。
 *
 * 运行：node scripts/browser-walkthrough.mjs
 */
import { chromium } from 'playwright-core';

const EXECUTABLE =
  'C:/Users/24879/.agent-browser/browsers/chrome-154.0.8037.57/chrome.exe';
const BASE = 'http://localhost:5173';
const SHOT_DIR = 'C:/Users/24879/WorkBuddy/2026-09-28-19-14-15/zhuangban/demo/screenshots';

import { mkdirSync } from 'node:fs';

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ' —— ' + detail : ''}`);
}

async function main() {
  mkdirSync(SHOT_DIR, { recursive: true });
  const browser = await chromium.launch({
    executablePath: EXECUTABLE,
    headless: true,
    args: ['--no-sandbox', '--disable-gpu', '--disable-crashpad', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
  });
  const page = await browser.newPage({ viewport: { width: 430, height: 932 } });

  /** 用演示控制面板跳转到指定页面（跳完立即关闭面板，避免遮挡后续点击） */
  const jumpTo = async (label) => {
    await page.getByRole('button', { name: '演示控制' }).click();
    await page.getByRole('button', { name: label, exact: true }).click();
    await page.getByRole('button', { name: '关闭演示控制' }).click();
    await page.waitForTimeout(200);
  };

  // 捕获控制台错误与未捕获异常：React 循环更新会在这里留下痕迹
  const consoleErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => consoleErrors.push(String(err)));

  let step = 0;
  const shot = async (name) => {
    step++;
    await page.screenshot({ path: `${SHOT_DIR}/${String(step).padStart(2, '0')}-${name}.png` });
  };

  // 1. 首页
  await page.goto(BASE, { waitUntil: 'load' });
  check('首页标题与开始按钮', await page.getByRole('button', { name: '开始使用' }).isVisible());
  check('顶栏无障碍设置存在', await page.getByRole('button', { name: /语音播报/ }).isVisible());
  await shot('home');

  // 2. 选择目标口红
  await page.getByRole('button', { name: '开始使用' }).click();
  await page.getByRole('radio', { name: /晨曦玫瑰/ }).check();
  await page.getByRole('button', { name: /确认选择/ }).click();
  await shot('select-target');

  // 3. 故意确认另一支 → 不一致提示
  await page.getByRole('button', { name: '手动选择我拿起的口红' }).click();
  await page.getByRole('radio', { name: /豆沙物语/ }).check();
  await page.getByRole('button', { name: '确认这支' }).click();
  const alertText = await page.getByRole('alert').innerText();
  check('不一致时明确提示"这支不是你刚才选择的口红"', alertText.includes('这支不是你刚才选择的口红'));
  await shot('mismatch');

  // 4. 重新确认（一致）
  await page.getByRole('button', { name: '重新确认' }).click();
  await page.getByRole('button', { name: '手动选择我拿起的口红' }).click();
  await page.getByRole('radio', { name: /晨曦玫瑰/ }).check();
  await page.getByRole('button', { name: '确认这支' }).click();
  await page.waitForURL('**/');
  check('重新确认一致后进入拍摄准备', (await page.getByRole('heading', { name: /拍摄准备/ }).count()) > 0);
  await shot('camera-prep');

  // 5. 摄像头：真实 getUserMedia（fake device）打开
  await page.getByRole('button', { name: '打开摄像头' }).click();
  try {
    await page.getByLabel('摄像头实时预览').waitFor({ timeout: 8000 });
    check('摄像头预览已挂载（视频元素出现）', true);
  } catch {
    check('摄像头预览已挂载（视频元素出现）', false, '8 秒内未出现 video 元素');
  }
  await shot('camera-live');
  // 关闭摄像头释放（提示浮层可能覆盖按钮，用 force 直接派发点击）
  await page.getByRole('button', { name: '关闭摄像头' }).click({ force: true });
  await page.waitForTimeout(200);

  // 6. 路径 A：跳过 → 调整 → 下一步 → 完成页（关键回归：不能变成 5/5）
  await page.getByRole('button', { name: '进入分步助手' }).click();
  await page.getByRole('button', { name: '我很熟练，跳过教学' }).click();
  check('A1 跳过后显示"已跳过教学"', (await page.getByText('已跳过教学').count()) > 0);
  await shot('steps-skipped');
  await page.getByRole('button', { name: '进入妆后复核' }).click();
  await page.getByRole('button', { name: /再调整一下/ }).click();
  await page.getByRole('button', { name: '下一步' }).click();
  const kindA = await page
    .locator('[data-completion-kind]')
    .getAttribute('data-completion-kind')
    .catch(() => null);
  check('A2 跳过→调整→下一步 后仍是 skipped，不是全部完成', kindA === 'skipped', String(kindA));
  await shot('steps-skip-adjust');
  await page.getByRole('button', { name: '进入妆后复核' }).click();
  await page.getByRole('button', { name: /结束，查看本次记录/ }).click();
  const doneA = await page.getByText('分步教学：').innerText().catch(() => '');
  check(
    'A3 完成页显示"已跳过教学"，不是 5/5',
    /已跳过教学/.test(doneA) && !/全部 5 步/.test(doneA),
    doneA
  );
  await shot('done-skipped');
  await page.getByRole('button', { name: /结束本次使用，返回首页/ }).click();

  // 6b. 路径 B：教学中途返回上一页 → 再次进入应恢复进度
  await jumpTo('分步助手');
  await page.getByRole('button', { name: '开始教学' }).click();
  await page.getByRole('button', { name: '下一步' }).click();
  await page.getByRole('button', { name: '下一步' }).click();
  const before = await page.getByTestId('step-title').innerText().catch(() => '');
  check('B1 教学推进到第 3 步', /第 3 步/.test(before), before);
  // 顶栏返回上一页（不触发 RESET）
  await page.getByRole('button', { name: '← 返回' }).click();
  await page.waitForTimeout(200);
  check('B2 已离开分步页', (await page.getByTestId('step-guide').count()) === 0);
  // 再次进入
  await jumpTo('分步助手');
  const after = await page.getByTestId('step-title').innerText().catch(() => '');
  check('B3 返回后恢复到第 3 步（进度未丢失）', /第 3 步/.test(after), after);
  await shot('steps-restored');

  // 6c. 路径 C：完整完成五步 → 调整 → 下一步 → 仍是全部完成
  await page.getByRole('button', { name: '下一步' }).click();
  await page.getByRole('button', { name: '下一步' }).click();
  await page.getByRole('button', { name: '下一步' }).click();
  const kindC1 = await page
    .locator('[data-completion-kind]')
    .getAttribute('data-completion-kind')
    .catch(() => null);
  check('C1 完整走完五步后是 all-done', kindC1 === 'all-done', String(kindC1));
  await page.getByRole('button', { name: '进入妆后复核' }).click();
  await page.getByRole('button', { name: /再调整一下/ }).click();
  await page.getByRole('button', { name: '下一步' }).click();
  const kindC2 = await page
    .locator('[data-completion-kind]')
    .getAttribute('data-completion-kind')
    .catch(() => null);
  check('C2 全部完成后再调整仍是 all-done', kindC2 === 'all-done', String(kindC2));
  await shot('steps-adjust-after-complete');
  await page.getByRole('button', { name: '进入妆后复核' }).click();

  // 7. 复核：真实模式禁用（未配置 Key），演示模式可用
  const realRadio = page.getByRole('radio', { name: /真实分析模式/ });
  check('未配置 Key 时真实模式禁用', await realRadio.isDisabled());
  const realLabel = await page.getByText(/未配置 API Key|分析服务已启动/).first().innerText().catch(() => '');
  check('禁用原因可读', realLabel.length > 0, realLabel);
  check('演示模式持续显示模拟标识', (await page.getByText('模拟结果，不是实际识别').count()) > 0);
  // 切换预设：疑似局部越界
  await page.getByRole('radio', { name: /疑似局部越界/ }).check();
  check('演示预设切换生效', (await page.getByText('示例：疑似局部越界').count()) > 0);
  await shot('review-demo');
  // 重新拍摄入口存在
  check('提供重新拍摄/再调整/结束三个操作', (await page.getByRole('button', { name: '重新拍摄' }).count()) > 0 && (await page.getByRole('button', { name: /再调整一下/ }).count()) > 0 && (await page.getByRole('button', { name: /结束，查看本次记录/ }).count()) > 0);

  // 8. 完成页 → 结束清空（路径 C 为完整完成教学，应显示"已完成全部 5 步"）
  await page.getByRole('button', { name: /结束，查看本次记录/ }).click();
  const donePanel = await page.getByText('分步教学：').innerText().catch(() => '');
  check(
    'C3 完成页显示"已完成全部 5 步"',
    /已完成全部 5 步/.test(donePanel),
    donePanel
  );
  await shot('done');
  await page.getByRole('button', { name: /结束本次使用，返回首页/ }).click();
  check('结束后返回首页', (await page.getByRole('button', { name: '开始使用' }).count()) > 0);
  // 再次进入复核（通过演示控制跳转）验证照片已清空
  await jumpTo('妆后复核');
  check('结束后照片已清空（复核页无照片预览）', (await page.getByAltText(/照片预览/).count()) === 0);
  await shot('review-cleared');

  // 9. 控制台检查：React 循环更新 / 未捕获异常
  const loopErrors = consoleErrors.filter((e) =>
    /Maximum update depth|Too many re-renders/i.test(e)
  );
  check('控制台无 React 循环更新错误', loopErrors.length === 0, loopErrors.join(' | ').slice(0, 200));
  const otherErrors = consoleErrors.filter(
    (e) => !/Maximum update depth|Too many re-renders/i.test(e)
  );
  check('控制台无其它错误', otherErrors.length === 0, otherErrors.join(' | ').slice(0, 300));

  await browser.close();

  const failed = results.filter((r) => !r.ok);
  console.log(`\n浏览器实测：${results.length - failed.length}/${results.length} 项通过`);
  if (failed.length) {
    console.log('未通过项：', failed.map((f) => f.name).join('；'));
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('浏览器实测失败：', err);
  process.exit(1);
});
