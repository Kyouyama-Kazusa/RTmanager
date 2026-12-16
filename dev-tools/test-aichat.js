/* v0.21.0 回归测试：AI 单一模型 / 既往治疗含手术·化疗·内分泌 / 全局 AI 对话 / 日历未来 14 天折叠
   用法：node test-aichat.js

   设计原则同其余套件：驱动**真实渲染结果与真实委托**（fire / fireFromHtml），
   不把产品逻辑在测试里复述一遍。 */
const fs = require('fs');
const path = require('path');
function appRoot() {
  var cands = [path.join(__dirname, '..'), path.join(__dirname, '..', '..', 'radiotherapy-ward')];
  for (var i = 0; i < cands.length; i++) {
    if (fs.existsSync(path.join(cands[i], 'index.html'))) return cands[i];
  }
  return cands[0];
}
const DIR = appRoot();
let html = fs.readFileSync(path.join(DIR, 'index.html'), 'utf8');
let js = html.match(/<script>([\s\S]*?)<\/script>/)[1].replace(/^init\(\);\s*$/m, '');

/* ---------- DOM 桩 ---------- */
const elById = {};
function makeEl(id) {
  return {
    id: id || '', innerHTML: '', textContent: '', hidden: false, style: {}, value: '',
    type: '', checked: false, accept: '', files: null, scrollTop: 0, scrollHeight: 0,
    classList: {
      _s: {}, add(c) { this._s[c] = 1; }, remove(c) { delete this._s[c]; },
      toggle(c, f) { if (f === undefined) { this._s[c] ? delete this._s[c] : this._s[c] = 1; } else if (f) this._s[c] = 1; else delete this._s[c]; },
      contains(c) { return !!this._s[c]; }
    },
    addEventListener() { }, onclick: null, onchange: null,
    dataset: {}, parentElement: null, children: [],
    appendChild() { }, removeChild() { }, click() { }, remove() { }, focus() { }, querySelector() { return null; },
    setAttribute(k, v) { this['attr_' + k] = v; }, getAttribute(k) { return this['attr_' + k]; }
  };
}
function getEl(id) { if (!elById[id]) elById[id] = makeEl(id); return elById[id]; }

let clickHandler = null, inputHandler = null, keyHandler = null;
const winHandlers = {};
const store = {};
global.localStorage = {
  getItem(k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
  setItem(k, v) { store[k] = String(v); }, removeItem(k) { delete store[k]; },
  key(i) { return Object.keys(store)[i] || null; }, get length() { return Object.keys(store).length; }
};
const toasts = [];
globalThis.__rtToastSink = function (m) { toasts.push(String(m)); };

global.document = {
  getElementById(id) { return getEl(id); },
  querySelectorAll() { return []; }, querySelector() { return null; },
  createElement() { return makeEl(); },
  body: { appendChild() { }, removeChild() { } },
  addEventListener(ev, fn) {
    if (ev === 'click') clickHandler = fn;
    if (ev === 'input') inputHandler = fn;
    if (ev === 'keydown') keyHandler = fn;
  },
  documentElement: makeEl(), visibilityState: 'visible',
  location: { search: '', protocol: 'file:' }
};
global.window = global;
global.location = { search: '', protocol: 'file:' };
global.requestAnimationFrame = (cb) => { if (cb) cb(); };
global.alert = () => { };
global.confirm = () => true;
global.navigator = { userAgent: 'Mozilla/5.0' };
global.crypto = require('crypto').webcrypto;
global.URL = { createObjectURL() { return 'blob:x'; }, revokeObjectURL() { } };
global.Blob = function () { };
global.FileReader = function () { };
global.AbortController = function () { this.signal = {}; this.abort = function () { }; };
global.setInterval = () => 0; global.clearInterval = () => { };

/* ---------- History 桩（保证 nav 相关调用不崩；层级断言由 test-backnav 负责） ---------- */
const Hist = (function () {
  let entries = [{ state: null }], ptr = 0, pending = [];
  return {
    get length() { return entries.length; },
    get state() { return entries[ptr] ? entries[ptr].state : null; },
    reset() { entries = [{ state: null }]; ptr = 0; pending = []; },
    _ptr() { return ptr; },
    pushState(st) { entries = entries.slice(0, ptr + 1); entries.push({ state: st === undefined ? null : JSON.parse(JSON.stringify(st)) }); ptr = entries.length - 1; },
    replaceState(st) { entries[ptr] = { state: st === undefined ? null : JSON.parse(JSON.stringify(st)) }; },
    go(d) {
      const np = ptr + d;
      if (np < 0 || np >= entries.length) return;
      ptr = np;
      pending.push(() => { (winHandlers.popstate || []).forEach(fn => fn({ state: entries[ptr] && entries[ptr].state })); });
    },
    back() { this.go(-1); },
    flush() { while (pending.length) { const f = pending.shift(); f(); } }
  };
})();
global.history = {
  get length() { return Hist.length; }, get state() { return Hist.state; },
  pushState(s) { Hist.pushState(s); }, replaceState(s) { Hist.replaceState(s); },
  go(d) { Hist.go(d); }, back() { Hist.back(); }, forward() { Hist.go(1); }
};
global.addEventListener = function (ev, fn) { (winHandlers[ev] = winHandlers[ev] || []).push(fn); };
global.removeEventListener = function () { };

/* ---------- 可编程 fetch ---------- */
let fetchPlan = null; let fetchLog = [];
global.fetch = function (url, opts) {
  const plan = fetchPlan || { status: 200, body: '{}' };
  fetchLog.push({ url, opts, body: opts && opts.body ? JSON.parse(opts.body) : null });
  if (plan.reject) return Promise.reject(plan.reject);
  return Promise.resolve({
    ok: plan.status >= 200 && plan.status < 300,
    status: plan.status,
    text: () => Promise.resolve(plan.body)
  });
};
function aiReply(obj) {
  return JSON.stringify({ choices: [{ message: { content: typeof obj === 'string' ? obj : JSON.stringify(obj) } }] });
}

eval(js
  .replace(/^var state = emptyState\(\);$/m, 'global.state = emptyState();')
  .replace(/^(\s*)state = (normalize\(|emptyState\(|buildDemoState\(|\{ version)/gm,
           '$1global.state = $2'));

let pass = 0, fail = 0;
function ok(cond, msg, extra) {
  if (cond) pass++;
  else { fail++; console.log('  ✘ ' + msg + (extra !== undefined ? '  → ' + JSON.stringify(extra).slice(0, 240) : '')); }
}
function group(n) { console.log(''); console.log('--- ' + n + ' ---'); }
function fire(act, data) {
  const el = makeEl(); el.dataset.act = act; Object.assign(el.dataset, data || {});
  clickHandler({ target: el });
}
/* 从真实渲染结果里取按钮点击（校验按钮自带 data-* 是否齐全） */
function fireFromHtml(h, act, nth) {
  const re = new RegExp('<button[^>]*data-act="' + act + '"[^>]*>', 'g');
  const all = String(h).match(re) || [];
  const tag = all[nth || 0];
  if (!tag) { ok(false, 'fireFromHtml: 渲染结果里找不到 data-act="' + act + '"'); return false; }
  const el = makeEl();
  (tag.match(/data-([a-z-]+)="([^"]*)"/g) || []).forEach(function (a) {
    const m = a.match(/data-([a-z-]+)="([^"]*)"/);
    if (m) el.dataset[m[1].replace(/-(\w)/g, function (_, c) { return c.toUpperCase(); })] = m[2];
  });
  clickHandler({ target: el });
  return true;
}
function flush() { Hist.flush(); }
function tick(ms) { return new Promise(r => setTimeout(r, ms || 14)); }
function keys() { return Object.keys(store); }
const today = todayStr();
function mk(o) {
  state = normalize({ version: 2, updatedAt: '', patients: [Object.assign(
    { name: '测试', status: '在治', treatDays: [1, 2, 3, 4, 5], startDate: today, fractions: '20', totalDose: '40', dosePerFraction: '2' }, o)] });
  state.patients[0].status = state.patients[0].status || '在治';
  return state.patients[0];
}

(async function main() {
  console.log('========== v0.21.0：AI 单模型 / 既往治疗 / AI 对话 / 日历折叠 ==========');

  Hist.reset();
  bind();
  setMakeup(today, '测试·今天上班');

  /* ================================================================ */
  group('1. 单一模型（v0.21.0：不再区分文字/图片模型）');

  ok(typeof aiModelOf === 'function', 'aiModelOf 存在');
  ok(aiModelOf({ model: 'glm-4v-flash' }) === 'glm-4v-flash', '取 model');
  ok(aiModelOf({ model: '', visionModel: 'old-v' }) === 'old-v', '★ 旧配置只有 visionModel 时回落取它（向后兼容）');
  ok(aiModelOf({ model: 'new-m', visionModel: 'old-v' }) === 'new-m', '两者都有时以 model 为准');
  ok(aiModelOf({}) === '', '都没有时返回空串（aiReady 会拦住）');
  ok(typeof aiRequest === 'function', 'aiRequest 存在（多轮消息底座）');
  ok(typeof aiChat === 'function', 'aiChat 仍在（对外行为不变）');

  /* 配置只填 model 即可用；只有 visionModel 的旧配置也能用 */
  lsSet('radiotherapy.ai', { provider: 'zhipu', baseUrl: 'https://x/v1', apiKey: '', model: 'm1', visionModel: 'm1', prompt: '' });
  ok(aiReady() === true, '只填一个模型即可用');
  lsSet('radiotherapy.ai', { provider: 'zhipu', baseUrl: 'https://x/v1', apiKey: '', model: '', visionModel: 'legacy', prompt: '' });
  ok(aiReady() === true && aiModelOf() === 'legacy', '★ 老配置（只有 visionModel）仍然可用');
  lsSet('radiotherapy.ai', { provider: 'zhipu', baseUrl: '', apiKey: '', model: 'm1', visionModel: 'm1', prompt: '' });
  ok(aiReady() === false, '没填 API 地址 → 未就绪');
  lsSet('radiotherapy.ai', { provider: 'zhipu', baseUrl: 'https://x/v1', apiKey: '', model: '', visionModel: '', prompt: '' });
  ok(aiReady() === false, '没填模型 → 未就绪');

  /* 旧 AI 设置弹层不再出现「图片模型」字段 */
  sheetAiConfig();
  const cfgHtml = getEl('sheetBody').innerHTML;
  ok(cfgHtml.indexOf('name="model"') >= 0, '设置弹层有「模型」输入框');
  ok(cfgHtml.indexOf('visionModel') < 0, '★★ 设置弹层已移除图片模型字段');
  ok(cfgHtml.indexOf('文字与图片') >= 0 || cfgHtml.indexOf('同一个模型') >= 0, '★ 有单一模型说明文案');
  closeSheet();

  /* ================================================================ */
  group('2. 既往治疗：手术 / 化疗 / 内分泌都要落进时间轴');

  ok(typeof aiCourseKindOf === 'function', 'aiCourseKindOf 存在');
  ok(aiCourseKindOf('surgery', '') === 'surgery', 'kind=surgery');
  ok(aiCourseKindOf('', '肺癌肺叶切除术') === 'surgery', '按名称兜底识别手术');
  ok(aiCourseKindOf('chemo', '') === 'chemo', 'kind=chemo');
  ok(aiCourseKindOf('', 'AC方案化疗') === 'chemo', '按名称兜底识别化疗');
  ok(aiCourseKindOf('', '来曲唑内分泌治疗') === 'other', '内分泌归 other');
  ok(aiCourseKindOf('radio', '放疗') === 'other', '★ kind=radio 不生成放疗疗程（放疗不入既往治疗）');

  {
    const p = mk({ name: '赵六' });
    p.courses = normalizeAiOtherList([
      { kind: 'surgery', title: '乳腺癌改良根治术', date: '2023-11-20' },
      { kind: 'chemo', title: 'AC方案化疗', startDate: '2024-01-05', regimen: 'AC' },
      { title: '来曲唑内分泌治疗', startDate: '2024-03-01' },
      { title: '奥希替尼靶向治疗', startDate: '2024-02-01' }
    ]);
    const tl = treatmentTimeline(p);
    const txt = JSON.stringify(tl);
    ok(txt.indexOf('乳腺癌改良根治术') >= 0, '★★ 手术出现在治疗时间轴');
    ok(txt.indexOf('来曲唑内分泌治疗') >= 0, '★★ 内分泌治疗出现在治疗时间轴');
    ok(txt.indexOf('AC方案化疗') >= 0 && txt.indexOf('奥希替尼靶向治疗') >= 0, '化疗/靶向仍在时间轴（无回归）');
    const surgNodes = tl.filter(x => x.kind === 'surgery');
    ok(surgNodes.length === 1 && surgNodes[0].date === '2023-11-20', '★ 手术按单日期节点排（日期正确）', surgNodes);
  }

  /* 既往治疗文本往返（复核界面的「既往治疗」文本框）保留 kind */
  {
    const txt = aiOtherTextOf({ otherTreatments: normalizeAiOtherList([
      { kind: 'surgery', title: '肺叶切除术', date: '2022-06-01' },
      { kind: 'chemo', title: 'TP方案化疗', startDate: '2022-07-01', regimen: 'TP' }
    ]) });
    const back = parseAiOtherText(txt);
    ok(back.ok && back.list.length === 2, '往返条数一致');
    ok(back.ok && back.list[0].kind === 'surgery' && back.list[0].date === '2022-06-01', '★ 手术 kind/date 往返保留', back.ok ? back.list[0] : '');
    ok(back.ok && back.list[1].kind === 'chemo' && back.list[1].regimen === 'TP', '★ 化疗 kind/regimen 往返保留', back.ok ? back.list[1] : '');
  }

  /* ================================================================ */
  group('3. 日历「未来 14 天日程」默认折叠');

  {
    mk({ name: '折叠甲' });
    view.page = 'tab'; view.tab = 'cal';
    view.calY = +today.slice(0, 4); view.calM = +today.slice(5, 7);
    view.calUpcomingOpen = false;
    render();
    const keysBeforeToggle = keys().slice();
    const h = getEl('view').innerHTML;
    const i = h.indexOf('未来 14 天日程');
    ok(i >= 0, '★ 未来 14 天日程区块存在（有未来日次时）');
    ok(/id="calUpcoming"[^>]*hidden/.test(h), '★★ 默认折叠（容器带 hidden）');
    ok(h.indexOf('▸ 展开') >= 0, '★ 折叠时按钮显示「▸ 展开」');
    ok(h.indexOf('▾ 收起') < 0, '折叠时不显示「▾ 收起」');
    /* 折叠 ≠ 不渲染：明细仍在 DOM 里（hidden 只是 CSS 层） */
    const seg = h.slice(i);
    ok(seg.indexOf('折叠甲') >= 0, '★ 折叠状态下明细仍在 HTML 里（不丢数据）');

    ok(fireFromHtml(h, 'cal-upcoming-toggle'), '折叠按钮可点击（data-act 存在）');
    ok(view.calUpcomingOpen === true, '点击后状态变为展开');
    const h2 = getEl('view').innerHTML;
    ok(!/id="calUpcoming"[^>]*hidden/.test(h2), '★★ 展开后容器不再 hidden');
    ok(h2.indexOf('▾ 收起') >= 0 && h2.indexOf('▸ 展开') < 0, '★ 展开时按钮显示「▾ 收起」');

    fireFromHtml(h2, 'cal-upcoming-toggle');
    ok(view.calUpcomingOpen === false, '再点一次收回折叠');
    ok(/id="calUpcoming"[^>]*hidden/.test(getEl('view').innerHTML), '★★ 再次折叠生效');

    /* 折叠状态不落盘（不新增 localStorage 键、不改 radiotherapy.v1 结构） */
    const addedKeys = keys().filter(k => keysBeforeToggle.indexOf(k) < 0);
    ok(addedKeys.length === 0, '★ 折叠状态不写 localStorage（不新增键）', addedKeys);
    const rawMain = JSON.parse(store['radiotherapy.v1'] || '{}');
    ok(JSON.stringify(rawMain).indexOf('calUpcoming') < 0 && JSON.stringify(rawMain).indexOf('aiChat') < 0,
      '★ 折叠/对话状态不进 radiotherapy.v1（不污染数据）');
  }

  /* ================================================================ */
  group('4. AI 对话页：入口与渲染');

  {
    lsSet('radiotherapy.ai', { provider: 'zhipu', baseUrl: '', apiKey: '', model: '', visionModel: '', prompt: '' });
    view.page = 'tab'; view.tab = 'ward'; view.pid = null; render();
    ok(getEl('btnAi').hidden === false, '★ 标签页上 💬 按钮可见');
    ok(getEl('btnData').hidden === false && getEl('btnBack').hidden === true, '标签页 chrome 正常');

    /* 进对话页（真实点击监听被桩吞掉了 → 直接走等价赋值，再由 render 验证 chrome） */
    view.page = 'aichat'; render();
    ok(getEl('view').innerHTML.indexOf('AI 对话') >= 0 || getEl('title').textContent === 'AI 对话', '标题为「AI 对话」');
    ok(getEl('btnAi').hidden === true, '★ 对话页隐藏 💬（避免重复进入）');
    ok(getEl('btnBack').hidden === false, '★ 对话页显示返回 ‹');
    ok(getEl('btnData').hidden === true && getEl('tabbar').hidden === true, '对话页隐藏标签栏与 ⋯');

    const h0 = getEl('view').innerHTML;
    ok(h0.indexOf('尚未配置 AI') >= 0, '未配置时有提示');
    ok(h0.indexOf('id="aiChatInput"') >= 0, '有输入框');
    ok(h0.indexOf('data-ai-input="1"') >= 0, '输入框带草稿标记');
    ok(h0.indexOf('data-act="ai-chat-send"') >= 0, '有发送按钮');
    ok((h0.match(/data-act="ai-chat-ex"/g) || []).length >= 3, '★ 空对话时给示例句（≥3 条）');
    ok(h0.indexOf('只给出「修改方案」') >= 0 || h0.indexOf('确认执行') >= 0, '★ 页面说明「先出方案、确认后才写入」');

    lsSet('radiotherapy.ai', { provider: 'zhipu', baseUrl: 'https://x/v1', apiKey: '', model: 'm1', visionModel: 'm1', prompt: '' });
    render();
    ok(getEl('view').innerHTML.indexOf('尚未配置 AI') < 0, '已配置时不再提示去配置');

    const before = getEl('view').innerHTML;
    fireFromHtml(before, 'ai-chat-ex', 0);
    ok(String(view.aiChatInput || '').length > 0, '★ 点示例句把文字填进草稿', view.aiChatInput);
    fire('ai-chat-clear');
    ok(aiChatLog.length === 0 && String(view.aiChatInput) === '', '★ 清空对话后日志与草稿都清空');

    /* 输入草稿走 input 委托（不重绘） */
    if (inputHandler) {
      inputHandler({ target: { dataset: { aiInput: '1' }, value: '草稿文本' } });
      ok(view.aiChatInput === '草稿文本', '★ 输入内容记入 view.aiChatInput（不触发重绘）');
    }
    /* Ctrl+Enter 发送：没有内容时只提示，不崩 */
    view.aiChatInput = '';
    const t0 = toasts.length;
    if (keyHandler) keyHandler({ key: 'Enter', ctrlKey: true, target: { dataset: { aiInput: '1' } }, preventDefault() { } });
    ok(toasts.length > t0 && /请先输入内容/.test(toasts[toasts.length - 1]), '★ Ctrl+Enter 空内容时提示（不误发）');
  }

  /* ================================================================ */
  group('5. aiChatParseReply 容错');

  ok(aiChatParseReply('{"reply":"好的","actions":[]}').reply === '好的', '标准 JSON');
  ok(aiChatParseReply('```json\n{"reply":"a","actions":[{"op":"status"}]}\n```').actions.length === 1, '★ 带 markdown 代码块也能解析');
  ok(aiChatParseReply('{"op":"update","patientId":"x","fields":{"bedNo":"3"}}').actions.length === 1, '★ 直接给单个 op 也接');
  ok(aiChatParseReply('[{"op":"status"}]').actions.length === 1, '★ 直接给 actions 数组也接');
  ok(aiChatParseReply('就是一段普通文本').reply.indexOf('普通文本') >= 0, '不是 JSON → 回退为纯文本回复');
  ok(aiChatParseReply('{"message":"用 message 字段"}').reply === '用 message 字段', 'message 字段兜底');

  /* ================================================================ */
  group('6. aiChatRoster：只发必要上下文');

  {
    state = normalize({ version: 2, updatedAt: '', patients: [
      { name: '在治A', status: '在治', mrn: 'M1', ward: '放疗科一病区', bedNo: '3', diagnosis: '鼻咽癌', startDate: today, fractions: '10' },
      { name: '归档B', status: '治疗完成', mrn: 'M2', diagnosis: '肺癌', startDate: '2020-01-01' }
    ] });
    state.patients[0].notes = [{ id: 'n1', at: '', content: '备注内容' }];
    state.patients[0].courses = [{ id: 'c1', kind: 'surgery', title: '肺叶切除术', date: '2023-01-01' }];
    const r = aiChatRoster();
    ok(r.length === 2, '名册含全部患者');
    const a = r[0], b = r[1];
    ok(a.id && a.bedNo === '3' && a.diagnosis === '鼻咽癌' && a.notes.length === 1 && a.courses.length === 1, '★ 在治患者给全字段 + 备注 + 疗程');
    ok(b.id && b.name === '归档B' && b.status === '治疗完成', '归档患者仍在名册（可被管理）');
    ok(b.diagnosis === undefined && b.notes === undefined && b.courses === undefined, '★★ 归档患者只给名单摘要（不塞整库）');
  }

  /* ================================================================ */
  group('7. aiChatPrepare：校验与忽略（不写库）');

  {
    state = normalize({ version: 2, updatedAt: '', patients: [
      { name: '张三', status: '在治', mrn: 'M1', bedNo: '12', startDate: today, fractions: '20' },
      { name: '李四', status: '在治', mrn: 'M2', bedNo: '13', startDate: today, fractions: '20' },
      { name: '同名', status: '在治', mrn: 'M3', startDate: today, fractions: '20' },
      { name: '同名', status: '在治', mrn: 'M4', startDate: today, fractions: '20' }
    ] });
    const Z = state.patients[0], L = state.patients[1];

    let r = aiChatPrepare([{ op: 'update', patientId: Z.id, fields: { bedNo: '15', sex: '男' } }]);
    ok(r.list.length === 1 && r.list[0].fields.bedNo === '15' && r.list[0].fields.sex === '男', '合法 update 进入待确认');
    ok(r.preview[0].indexOf('床号') >= 0 && r.preview[0].indexOf('12') >= 0 && r.preview[0].indexOf('15') >= 0, '★ 预览写明「旧值 → 新值」', r.preview[0]);

    r = aiChatPrepare([{ op: 'update', patientId: Z.id, fields: { nickname: '阿三' } }]);
    ok(r.list.length === 0 && r.skipped.length === 1, '★ 未知字段被忽略并提示', r.skipped);

    r = aiChatPrepare([{ op: 'update', patientId: Z.id, fields: { sex: '男性' } }]);
    ok(r.list.length === 1 && r.list[0].fields.sex === '男', '枚举值模糊匹配（男性→男）', r.list);

    r = aiChatPrepare([{ op: 'update', patientId: Z.id, fields: { age: 'abc' } }]);
    ok(r.list.length === 0 && r.skipped.length === 1, '★ 无法识别的数值被忽略（不写脏数据）', r.skipped);

    r = aiChatPrepare([{ op: 'update', patientId: Z.id, fields: { name: '' } }]);
    ok(r.list.length === 0, '★ 姓名不允许改成空');

    r = aiChatPrepare([{ op: 'update', patientId: 'not-exist', fields: { bedNo: '1' } }]);
    ok(r.list.length === 0 && /没找到/.test(r.skipped[0] || ''), '★ 不存在的 id 被忽略', r.skipped);

    r = aiChatPrepare([{ op: 'update', patient: '同名', fields: { bedNo: '1' } }]);
    ok(r.list.length === 0 && /2 位/.test(r.skipped[0] || ''), '★★ 同名患者不瞎猜（明说无法确定）', r.skipped);

    r = aiChatPrepare([{ op: 'update', patient: '张三', fields: { bedNo: '20' } }]);
    ok(r.list.length === 1 && r.list[0].patientId === Z.id, '★ 按姓名精确匹配到唯一患者');

    r = aiChatPrepare([{ op: 'status', patientId: Z.id, status: '已出院' }]);
    ok(r.list.length === 0 && /状态/.test(r.skipped[0] || ''), '★ 非法状态被忽略', r.skipped);

    r = aiChatPrepare([{ op: 'status', patientId: Z.id, status: '治疗完成', completedAt: '2026-01-02' }]);
    ok(r.list.length === 1 && r.list[0].completedAt === '2026-01-02', '合法状态变更进入待确认');

    r = aiChatPrepare([{ op: 'status', patientId: Z.id, status: '治疗完成' }]);
    ok(r.list.length === 1 && /^\d{4}-\d{2}-\d{2}$/.test(r.list[0].completedAt), '★ 未给完成日期时按排程末日补齐', r.list[0].completedAt);

    r = aiChatPrepare([{ op: 'note_add', patientId: Z.id, content: '' }]);
    ok(r.list.length === 0, '空备注被忽略');

    r = aiChatPrepare([{ op: 'note_add', patientId: Z.id, content: '今天复查血象正常' }]);
    ok(r.list.length === 1 && r.preview[0].indexOf('今天复查血象正常') >= 0, '★ 备注预览可读', r.preview[0]);

    r = aiChatPrepare([{ op: 'note_delete', patientId: Z.id, noteId: 'nope' }]);
    ok(r.list.length === 0, '不存在的备注 id 被忽略');

    r = aiChatPrepare([{ op: 'course_delete', patientId: Z.id, courseId: 'nope' }]);
    ok(r.list.length === 0, '不存在的疗程 id 被忽略');

    r = aiChatPrepare([{ op: 'course_add', patientId: Z.id, title: '', kind: 'chemo' }]);
    ok(r.list.length === 0, '空标题疗程被忽略');

    r = aiChatPrepare([{ op: 'course_add', patientId: Z.id, title: '来曲唑内分泌治疗', date: '2024-03-01' }]);
    ok(r.list.length === 1 && r.list[0].kind === 'other' && r.list[0].date === '2024-03-01', '★ course_add 保留 kind 与日期', r.list[0]);
    ok(/内分泌/.test(r.preview[0]) || /既往治疗/.test(r.preview[0]), '★ course_add 预览可读', r.preview[0]);

    r = aiChatPrepare([{ op: 'course_add', patientId: Z.id, title: '乳腺癌改良根治术', kind: 'surgery', date: '2023-11-20' }]);
    ok(r.list.length === 1 && r.list[0].kind === 'surgery', '★ course_add 支持手术类别');

    r = aiChatPrepare([{ op: 'drop_table', patientId: Z.id }]);
    ok(r.list.length === 0 && /不支持的操作/.test(r.skipped[0] || ''), '★ 未知操作被拒绝', r.skipped);

    r = aiChatPrepare([{ op: 'update', patientId: Z.id, fields: { simDate: '2026年1月5日' } }]);
    ok(r.list.length === 1 && r.list[0].fields.simDate === '2026-01-05', '★ 中文日期被归一化', r.list);

    /* 什么都没改：state 未被触碰 */
    ok(state.patients[0].bedNo === '12' && state.patients[1].bedNo === '13', '★★ 仅「待确认」阶段不改动任何数据');
  }

  /* ================================================================ */
  group('8. aiChatApply：执行与保存');

  {
    state = normalize({ version: 2, updatedAt: '', patients: [
      { name: '张三', status: '在治', mrn: 'M1', bedNo: '12', startDate: today, fractions: '20' },
      { name: '李四', status: '在治', mrn: 'M2', bedNo: '13', startDate: today, fractions: '20' }
    ] });
    const Z = state.patients[0], L = state.patients[1];

    const prep = aiChatPrepare([
      { op: 'update', patientId: Z.id, fields: { bedNo: '15', ward: '放疗科二病区' } },
      { op: 'note_add', patientId: Z.id, content: '今天复查血象正常' },
      { op: 'course_add', patientId: Z.id, title: '来曲唑内分泌治疗', date: '2024-03-01' },
      { op: 'status', patientId: L.id, status: '治疗完成', completedAt: '2026-02-01' }
    ]);
    ok(prep.list.length === 4, '四条操作全部待确认', prep.list.length);
    const n = aiChatApply(prep.list);
    ok(n === 4, '★ 执行 4 条', n);
    ok(Z.bedNo === '15' && Z.ward === '放疗科二病区', '★★ 字段被修改');
    ok(Z.notes.length === 1 && Z.notes[0].content === '今天复查血象正常', '★ 备注已添加');
    ok(Z.courses.length === 1 && Z.courses[0].title === '来曲唑内分泌治疗' && Z.courses[0].kind === 'other', '★ 既往治疗已添加');
    ok(L.status === '治疗完成' && L.completedAt === '2026-02-01', '★ 状态已改');
    /* 写盘验证：直接读 localStorage 的那条 JSON */
    const disk = JSON.parse(store['radiotherapy.v1'] || '{}');
    ok(disk.patients && disk.patients[0].bedNo === '15', '★★ 已 save() 写入本机存储');
    ok(disk.patients[0].notes.length === 1, '备注也落盘');

    /* note_update / note_delete / course_delete */
    const nid = Z.notes[0].id, cid = Z.courses[0].id;
    const p2 = aiChatPrepare([
      { op: 'note_update', patientId: Z.id, noteId: nid, content: '已复查' },
      { op: 'course_delete', patientId: Z.id, courseId: cid },
      { op: 'note_delete', patientId: Z.id, noteId: nid }
    ]);
    ok(p2.list.length === 3, '三条操作进入待确认');
    const n2 = aiChatApply(p2.list);
    ok(n2 === 3 && Z.notes.length === 0 && Z.courses.length === 0, '★ 备注改/删与疗程删除均生效', [n2, Z.notes.length, Z.courses.length]);

    /* 同一批里重复删同一条：第二条执行失败，但不应写成「执行成功」 */
    Z.notes = [{ id: 'nn1', at: '', content: '待删' }];
    const p3 = aiChatPrepare([{ op: 'note_delete', patientId: Z.id, noteId: 'nn1' }]);
    const n3 = aiChatApply(p3.list.concat(p3.list));
    ok(n3 === 1, '★ 重复删除只算成功一次', n3);
  }

  /* ================================================================ */
  group('9. 对话全流程：发送 → 待确认 → 确认执行 / 取消');

  {
    state = normalize({ version: 2, updatedAt: '', patients: [
      { name: '张三', status: '在治', mrn: 'M1', bedNo: '12', startDate: today, fractions: '20', totalDose: '40', dosePerFraction: '2' }
    ] });
    const Z = state.patients[0];
    setAiConfig({ provider: 'zhipu', baseUrl: 'https://api.example.com/v1/chat/completions', apiKey: 'k', model: 'glm-4v-flash', visionModel: 'glm-4v-flash', prompt: '' });
    aiChatLog = []; view.aiChatInput = ''; aiChatBusy = false;
    view.page = 'aichat'; render();
    const keysBefore = keys().filter(k => !/^radiotherapy\.snap\./.test(k));

    fetchLog = [];
    fetchPlan = { status: 200, body: aiReply({ reply: '好的，把床号改成 15。', actions: [{ op: 'update', patientId: Z.id, fields: { bedNo: '15' } }] }) };
    view.aiChatInput = '把张三的床号改成 15 床';
    aiChatSend();
    ok(aiChatLog.length === 1 && aiChatLog[0].role === 'user', '用户消息已入日志');
    ok(aiChatBusy === true, '等待回复期间标记 busy');
    ok(view.aiChatInput === '', '发送后清空草稿');
    await tick(30);
    ok(aiChatBusy === false, '回复到达后解除 busy');
    ok(aiChatLog.length === 2 && aiChatLog[1].role === 'assistant', '助手消息已入日志');
    ok(aiChatLog[1].actions.length === 1, '★ 解析出 1 条待确认操作');
    ok(state.patients[0].bedNo === '12', '★★ 回复到达时数据尚未改动（必须二次确认）');
    const h1 = getEl('view').innerHTML;
    ok(h1.indexOf('待确认的修改（1 项）') >= 0, '★★ 界面显示待确认卡片');
    ok(h1.indexOf('床号') >= 0 && h1.indexOf('15') >= 0, '★ 卡片写明改了什么');

    /* 请求体检查：带 patient roster、带 system、沿用单一模型 */
    const req = fetchLog[0];
    ok(req && req.body && req.body.model === 'glm-4v-flash', '★ 用配置的单一模型发请求', req && req.body && req.body.model);
    const msgs = req.body.messages || [];
    ok(msgs[0].role === 'system' && msgs[0].content.indexOf('actions') >= 0, 'system 提示词说明 actions 协议');
    const lastU = msgs[msgs.length - 1];
    ok(lastU.content.indexOf('【患者数据】') >= 0 && lastU.content.indexOf(Z.id) >= 0, '★ 本轮请求带患者数据（含 id）');
    ok(lastU.content.indexOf('把张三的床号改成 15 床') >= 0, '本轮请求带用户原文');

    /* 确认执行 */
    ok(fireFromHtml(h1, 'ai-chat-apply', 0), '确认按钮可点');
    ok(state.patients[0].bedNo === '15', '★★ 确认后数据被修改');
    ok(aiChatLog[1].applied === true, '该条标记为已执行');
    const h2 = getEl('view').innerHTML;
    ok(h2.indexOf('已执行 1 项') >= 0, '★ 界面显示「已执行」');
    ok(h2.indexOf('待确认的修改') < 0, '已确认卡片不再可再次确认');

    /* 重复点击不应二次修改 */
    fire('ai-chat-apply', { i: '1' });
    ok(state.patients[0].bedNo === '15' && aiChatLog[1].applied === true, '重复确认无副作用');

    /* 第二轮：取消（不写数据） */
    fetchPlan = { status: 200, body: aiReply({ reply: '要改李四床号吗？', actions: [{ op: 'update', patientId: Z.id, fields: { bedNo: '99' } }] }) };
    view.aiChatInput = '把床号改成 99';
    aiChatSend();
    await tick(30);
    ok(aiChatLog.length === 4, '第二轮对话入日志');
    const h3 = getEl('view').innerHTML;
    ok(h3.indexOf('待确认的修改（1 项）') >= 0, '第二轮也有待确认卡片');
    fireFromHtml(h3, 'ai-chat-cancel', 0);
    ok(state.patients[0].bedNo === '15', '★★ 取消后数据保持不变');
    ok(aiChatLog[3].dismissed === true, '标记为已取消');
    ok(getEl('view').innerHTML.indexOf('已取消') >= 0, '★ 界面显示已取消');
    fire('ai-chat-apply', { i: '3' });
    ok(state.patients[0].bedNo === '15', '取消后不能再执行');

    /* 历史消息只带文本（不重复塞整库） */
    fetchPlan = { status: 200, body: aiReply({ reply: '好的', actions: [] }) };
    fetchLog = [];
    view.aiChatInput = '现在有哪些在治患者？';
    aiChatSend();
    await tick(30);
    const msgs2 = fetchLog[0].body.messages || [];
    ok(msgs2.length >= 3, '多轮时带上历史消息', msgs2.length);
    ok(msgs2.filter(m => m.role === 'user' && m.content.indexOf('【患者数据】') >= 0).length === 1,
      '★★ 只有最后一条 user 带患者数据（历史不重复塞）');
    ok(aiChatLog[aiChatLog.length - 1].actions.length === 0, '无操作时 actions 为空');
    ok(getEl('view').innerHTML.indexOf('待确认的修改') < 0, '无操作时不渲染确认卡片');

    /* 不新增任何 localStorage 键（除既有快照键） */
    const keysAfter = keys().filter(k => !/^radiotherapy\.snap\./.test(k));
    const added = keysAfter.filter(k => keysBefore.indexOf(k) < 0);
    ok(added.length === 0, '★★ 对话功能不新增 localStorage 键', added);
  }

  /* ================================================================ */
  group('10. AI 对话边界：未配置 / 空输入 / busy / 请求失败 / 清空丢弃旧响应');

  {
    state = normalize({ version: 2, updatedAt: '', patients: [{ name: '张三', status: '在治', bedNo: '12', startDate: today, fractions: '20' }] });
    view.page = 'aichat'; aiChatLog = []; view.aiChatInput = ''; aiChatBusy = false; render();

    lsSet('radiotherapy.ai', { provider: 'zhipu', baseUrl: '', apiKey: '', model: '', visionModel: '', prompt: '' });
    let t0 = toasts.length;
    view.aiChatInput = '改床号';
    aiChatSend();
    ok(/配置/.test(toasts[toasts.length - 1] || '') && aiChatLog.length === 0, '★ 未配置时提示且不发请求', toasts[toasts.length - 1]);

    setAiConfig({ provider: 'zhipu', baseUrl: 'https://x/v1', apiKey: '', model: 'm1', visionModel: 'm1', prompt: '' });
    view.aiChatInput = '   ';
    t0 = toasts.length;
    aiChatSend();
    ok(/请先输入内容/.test(toasts[toasts.length - 1] || '') && aiChatLog.length === 0, '★ 空白输入不发送');

    aiChatBusy = true;
    view.aiChatInput = '改床号';
    t0 = toasts.length;
    aiChatSend();
    ok(/等待/.test(toasts[toasts.length - 1] || '') && aiChatLog.length === 0, '★ busy 时不重入');
    aiChatBusy = false;

    /* 请求失败：错误进对话，不崩、不改数据 */
    fetchPlan = { reject: new Error('网络不可用') };
    view.aiChatInput = '改床号';
    aiChatSend();
    await tick(30);
    ok(aiChatLog.length === 2 && /请求失败/.test(aiChatLog[1].text), '★ 请求失败写入对话提示', aiChatLog[1] && aiChatLog[1].text);
    ok(state.patients[0].bedNo === '12', '失败时不改数据');

    /* 模型给的 patientId 不存在：一条都执行不了时必须把原因显示出来（不能只剩一句「好的」） */
    fetchPlan = { status: 200, body: aiReply({ reply: '好的', actions: [{ op: 'update', patientId: 'ghost-id', fields: { bedNo: '9' } }] }) };
    view.aiChatInput = '把幽灵患者的床号改成 9';
    aiChatSend();
    await tick(30);
    const lastMsg = aiChatLog[aiChatLog.length - 1];
    ok(lastMsg.actions.length === 0 && lastMsg.skipped.length === 1, '★ 不存在的 id → 不生成待确认操作', lastMsg.skipped);
    ok(getEl('view').innerHTML.indexOf('无法执行已忽略') >= 0, '★★ 界面说明「无法执行已忽略」（不让用户以为改完了）');
    ok(state.patients[0].bedNo === '12', '被忽略的操作不改数据');

    /* 清空对话后，旧请求的响应必须丢弃（seq 守卫） */
    aiChatLog = []; view.aiChatInput = '';
    let resolveFn = null;
    global.fetch = function (url, opts) {
      fetchLog.push({ url, opts });
      return new Promise(function (res) { resolveFn = res; });
    };
    view.aiChatInput = '在吗';
    aiChatSend();
    await tick(10);
    aiChatClear();
    ok(aiChatLog.length === 0, '已清空');
    if (resolveFn) {
      resolveFn({ ok: true, status: 200, text: () => Promise.resolve(aiReply({ reply: '旧回复', actions: [] })) });
      await tick(30);
    }
    ok(aiChatLog.length === 0, '★★ 清空后到达的旧响应被丢弃（不复活对话）');
    ok(aiChatBusy === false, '清空同时复位 busy');

    /* 恢复 fetch 桩 */
    global.fetch = function (url, opts) {
      fetchLog.push({ url, opts, body: opts && opts.body ? JSON.parse(opts.body) : null });
      const plan = fetchPlan || { status: 200, body: '{}' };
      if (plan.reject) return Promise.reject(plan.reject);
      return Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(plan.body) });
    };
  }

  /* ================================================================ */
  group('11. 旧数据兼容（不破坏既有字段）');

  {
    /* v0.20.0 之前的数据：患者字段齐全但不含任何 v0.21.0 新字段 */
    const legacy = { version: 2, updatedAt: '', patients: [{
      id: 'p_old', name: '老数据', mrn: 'A1', sex: '男', age: '60', diagnosis: '食管癌', status: '在治',
      purpose: '根治性', technique: 'IMRT', totalDose: '50', fractions: '25', dosePerFraction: '2', startDate: today,
      courses: [{ id: 'c_old', kind: 'other', title: '奥希替尼靶向治疗', date: '2025-01-01', cycles: [] }],
      notes: [{ id: 'n_old', at: '', content: '老备注' }]
    }] };
    state = normalize(legacy);
    ok(state.patients[0].id === 'p_old' && state.patients[0].notes[0].content === '老备注', '旧数据字段完整保留');
    const tl = treatmentTimeline(state.patients[0]);
    ok(JSON.stringify(tl).indexOf('奥希替尼靶向治疗') >= 0, '旧疗程仍进时间轴');
    /* 老数据没有 extra 字段被删 */
    ok(JSON.stringify(state).indexOf('老备注') >= 0, '备注不丢');
  }

  console.log('');
  console.log('========================================');
  console.log('通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  console.log('========================================');
  if (fail) process.exit(1);
})();
