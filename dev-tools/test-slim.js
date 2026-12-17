/* 简洁版界面（v0.22.0，含 v0.22.1 细节修订）回归测试
   用法：node test-slim.js

   验证四件事：
     ① 默认仍是原版（升级不改变老用户界面），切换按钮能把界面切到简洁版并记住选择；
     ② 简洁版四个标签页（待办 / 在治 / 日历 / 完成）+ 患者详情都能渲染，
        且与经典版**同数**（同一套取数函数），关键信息与按钮一个不少；
     ③ 切来切去**不动数据**：state、radiotherapy.v1 的字节不变，
        唯一新增的存储键只有 radiotherapy.uimode；
     ④ 原版 HTML 与改动前逐字一致（同一模式重复渲染同一字符串），且老数据（无排程/无床号）不崩。
*/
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
let js = html.match(/<script>([\s\S]*?)<\/script>/)[1];
js = js.replace(/^init\(\);\s*$/m, '');

/* ---------- DOM 桩 ---------- */
const elById = {};
function makeEl(id) {
  return {
    id: id || '', innerHTML: '', textContent: '', hidden: false, style: {}, value: '',
    type: '', checked: false, accept: '', files: null,
    classList: {
      _s: {}, add(c) { this._s[c] = 1; }, remove(c) { delete this._s[c]; },
      toggle(c, f) { if (f === undefined) { this._s[c] ? delete this._s[c] : this._s[c] = 1; } else if (f) this._s[c] = 1; else delete this._s[c]; },
      contains(c) { return !!this._s[c]; }
    },
    addEventListener() { }, onclick: null, onchange: null,
    dataset: {}, parentElement: null, children: [],
    appendChild() { }, removeChild() { }, click() { }, remove() { }
  };
}
function getEl(id) { if (!elById[id]) elById[id] = makeEl(id); return elById[id]; }

let clickHandler = null, inputHandler = null, winHandlers = {};
const store = {};
global.localStorage = {
  getItem(k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
  setItem(k, v) { store[k] = String(v); }, removeItem(k) { delete store[k]; },
  key(i) { return Object.keys(store)[i] || null; }, get length() { return Object.keys(store).length; }
};
const bodyEl = makeEl('body');
global.document = {
  getElementById(id) { return getEl(id); },
  querySelectorAll() { return []; }, querySelector() { return null; },
  createElement() { return makeEl(); },
  body: bodyEl,
  addEventListener(ev, fn) { if (ev === 'click') clickHandler = fn; if (ev === 'input') inputHandler = fn; },
  documentElement: makeEl(), visibilityState: 'visible',
  location: { search: '', protocol: 'file:' }
};
global.window = global;
global.location = { search: '', protocol: 'file:' };
global.requestAnimationFrame = (cb) => { if (cb) cb(); };
global.alert = () => { };
global.confirm = () => true;
global.navigator = {};
global.URL = { createObjectURL() { return 'blob:x'; }, revokeObjectURL() { } };
global.Blob = function (parts, o) { this.parts = parts; this.type = o && o.type; };
global.FileReader = function () { };
global.AbortController = function () { this.signal = {}; this.abort = function () { }; };
global.fetch = () => Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve('{}') });
global.setInterval = () => 0; global.clearInterval = () => { };

eval(js
  .replace(/^var state = emptyState\(\);$/m, 'global.state = emptyState();')
  .replace(/^(\s*)state = (normalize\(|emptyState\(|buildDemoState\(|\{ version)/gm,
           '$1global.state = $2'));

let pass = 0, fail = 0;
function ok(cond, msg, extra) {
  if (cond) pass++;
  else { fail++; console.log('  ✘ ' + msg + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}
function group(n) { console.log(''); console.log('--- ' + n + ' ---'); }

/* 用真实点击委托触发一个动作 */
function fire(act, data) {
  const el = makeEl(); el.dataset.act = act; Object.assign(el.dataset, data || {});
  if (clickHandler) clickHandler({ target: el });
}
/* 模拟在搜索框里打字（input 委托） */
function typeKw(v) {
  const el = makeEl('wardKw'); el.dataset.act = 'ward-kw'; el.value = v;
  if (inputHandler) inputHandler({ target: el });
}
function keys() { return Object.keys(store); }

(function main() {
  console.log('========== 简洁版界面（v0.22.0 / v0.22.1） ==========');

  /* 从「刚打开应用」开始：全空存储 → load() 走正常读取路径 */
  state = buildDemoState();
  /* demo 患者本身没有病区/床号（日常录入里大多也有空床号）——给前两位补上，搜索才有的可搜 */
  state.patients[0].ward = '三病区'; state.patients[0].bedNo = '12';
  state.patients[1].ward = '三病区'; state.patients[1].bedNo = '15';
  save();
  view.page = 'tab'; view.tab = 'ward'; view.pid = null;
  bind();
  uiModeLoad();
  render();

  const P1 = state.patients[0];   // 王建国（在治，有中断）
  const P2 = state.patients[1];   // 李秀兰（在治，3/4）
  const snapState = () => JSON.stringify(state);
  const firstStateJson = snapState();

  /* ---------------- A. 默认仍是原版 ---------------- */
  group('A. 默认原版（升级不改老用户界面）');
  ok(view.uiMode === 'classic', '未设置过：模式默认 classic', view.uiMode);
  ok(!bodyEl.classList.contains('slim'), 'body 上没有 slim 类');
  ok(getEl('btnUiMode').hidden === false, '标签页上显示切换按钮');
  ok(getEl('btnUiMode').textContent === '简洁版', '按钮文案写「将要切到的模式」= 简洁版', getEl('btnUiMode').textContent);
  const classicWard = getEl('view').innerHTML;
  ok(classicWard.indexOf('在治患者') >= 0 && classicWard.indexOf('card pcard') >= 0, '原版在治页：原有结构仍在（section-title / .card.pcard）');
  ok(classicWard.indexOf('s-card') < 0, '原版渲染不含简洁版结构');

  /* ---------------- B. 切到简洁版 ---------------- */
  group('B. 切到简洁版');
  fire('ui-toggle');
  ok(view.uiMode === 'slim', '点击后 view.uiMode === slim', view.uiMode);
  ok(store[UI_MODE_KEY] === 'slim', '选择写入独立键 radiotherapy.uimode（不动 radiotherapy.v1）', keys());
  ok(bodyEl.classList.contains('slim'), 'body 加上 slim 类（样式的唯一开关）');
  ok(getEl('btnUiMode').textContent === '原版', '按钮文案翻为「原版」');
  ok(getEl('btnUiMode').hidden === false, '简洁版下切换按钮仍显示');
  const slimWard = getEl('view').innerHTML;
  ok(slimWard.indexOf('s-card') >= 0, '简洁版在治页：用 s-card 卡片');
  ok(slimWard.indexOf('card pcard') < 0, '简洁版不再出现原版 .card.pcard');
  ok(slimWard.indexOf('id="wardCount"') >= 0, '简洁版保留 #wardCount（搜索即时刷新要写它）');
  ok(slimWard.indexOf('id="wardList"') >= 0, '简洁版保留 #wardList（搜索即时刷新要换它）');
  ok(slimWard.indexOf('data-act="ai-import"') >= 0, '★ 简洁版仍保留 AI 导入入口');
  ok(slimWard.indexOf('data-act="add-patient"') >= 0, '★ 简洁版仍保留添加患者入口（FAB）');
  ok(slimWard.indexOf('s-fab') >= 0, 'FAB 在简洁版在治页出现');
  ok(slimWard.indexOf('王建国') >= 0 && slimWard.indexOf('李秀兰') >= 0 && slimWard.indexOf('张伟') >= 0, '★ 在治患者一个不少（三人都在）');
  ok(slimWard.indexOf('中断') >= 0, '中断状态仍显示（王建国中断中）');
  const classicNums = (classicWard.match(/治疗 <b>(\d+\/\d+)<\/b> 次/g) || []).map(s => s.match(/(\d+\/\d+)/)[1]).sort();
  const slimNums = (slimWard.match(/<b>(\d+\/\d+)<\/b> 次/g) || []).map(s => s.match(/(\d+\/\d+)/)[1]).sort();
  ok(classicNums.length >= 3 && JSON.stringify(classicNums) === JSON.stringify(slimNums),
    '★ 两版的「已做/总次数」逐人一致（同一口径）', [classicNums, slimNums]);
  ok(slimWard.indexOf('王建国') >= 0 && slimWard.indexOf('58') >= 0, '性别年龄仍在身份行');

  /* 简洁版搜索：就地只换 wardList 卡片（仍是 s-card） */
  group('B2. 简洁版搜索（input 委托 → wardSearchLive）');
  typeKw('12');
  const wl = getEl('wardList').innerHTML;
  ok(wl.indexOf('王建国') >= 0 && wl.indexOf('李秀兰') < 0, '搜「12」床只剩王建国', wl.length);
  ok(wl.indexOf('s-card') >= 0, '★ 搜索即时刷新仍用简洁版卡片（不会突然变回原版）');
  ok(getEl('wardCount').textContent === '1/' + state.patients.filter(p => p.status === '在治').length, '计数变成 1/N', getEl('wardCount').textContent);
  typeKw('');
  ok(getEl('wardCount').textContent === String(state.patients.filter(p => p.status === '在治').length), '清空后计数回到 N', getEl('wardCount').textContent);

  /* ---------------- C. 切回原版：HTML 与原版逐字一致，数据一动不动 ---------------- */
  group('C. 切回原版（原版渲染零变化 + 数据不动）');
  fire('ui-toggle');
  ok(view.uiMode === 'classic' && store[UI_MODE_KEY] === 'classic', '再点一次回到 classic 并记下');
  ok(!bodyEl.classList.contains('slim'), 'body 的 slim 类被去掉');
  ok(getEl('view').innerHTML === classicWard, '★★ 原版 HTML 与切换前逐字一致（经典版没有被改坏）');
  ok(snapState() === firstStateJson, '★★ 来回切换后 state 一个字节没变');
  ok(JSON.parse(store[LS_KEY]) && JSON.stringify(JSON.parse(store[LS_KEY]).patients) === JSON.stringify(JSON.parse(firstStateJson).patients),
    '★★ radiotherapy.v1 里的患者数据逐字不变');

  /* ---------------- D. 简洁版四个标签页都能渲染 ---------------- */
  group('D. 简洁版：待办 / 日历 / 完成');
  fire('ui-toggle');
  ok(uiSlim() === true, '重新进入简洁版');

  view.tab = 'todo'; render();
  const slimTodo = getEl('view').innerHTML;
  const todoItems = buildTodo();
  if (todoItems.length) {
    ok(slimTodo.indexOf('s-todo-grp') >= 0, '待办：有分组（s-todo-grp）');
    ok(slimTodo.indexOf('s-card') >= 0, '待办：用简洁版卡片');
    ok(slimTodo.indexOf('todo-sum') < 0, '★ 待办：去掉原版顶部摘要条（slim 不渲染）');
    const uniqTodo = new Set(todoItems.map(it => it.p.id)).size;
    ok(slimTodo.indexOf(uniqTodo + ' 位') >= 0, '待办：头部写「N 位」（按患者去重，与经典版同口径）', uniqTodo);
  } else {
    ok(slimTodo.indexOf('暂无待办') >= 0, '无待办时显示空态');
  }

  view.tab = 'cal'; render();
  const slimCal = getEl('view').innerHTML;
  ok(slimCal.indexOf('cal-wrap') >= 0 && slimCal.indexOf('cal-grid') >= 0, '日历：日历网格存在');
  ok(slimCal.indexOf('cal-legend') < 0, '★ 日历：简洁版不渲染图例（少 6 项说明）');
  ok(slimCal.indexOf('id="calUpcoming"') >= 0, '★ 日历：未来 14 天容器仍在（id=calUpcoming）');
  ok(/id="calUpcoming"\s+hidden/.test(slimCal), '★★ 简洁版「未来 14 天」默认折叠（hidden）');
  ok(slimCal.indexOf('data-act="cal-upcoming-toggle"') >= 0, '★ 折叠开关仍是同一个 data-act');
  ok(slimCal.indexOf('未来 14 天') >= 0, '折叠标题写着「未来 14 天」');
  /* v0.22.2：简洁版日历格保留「开始/结束」人数（不能只写两个字） */
  const badgeOnlyStart = calStatBadgesSlim({ treating: [], starting: [{ p: P2 }], ending: [] });
  ok(badgeOnlyStart.indexOf('始 1') >= 0, '★ 只有开始的日期：显示「始 1」', badgeOnlyStart);
  const badgeOnlyEnd = calStatBadgesSlim({ treating: [], starting: [], ending: [{ p: P1 }, { p: P2 }] });
  ok(badgeOnlyEnd.indexOf('终 2') >= 0, '★ 只有结束的日期：显示「终 2」', badgeOnlyEnd);
  const badgeAll = calStatBadgesSlim({ treating: [{ p: P1 }], starting: [{ p: P2 }], ending: [{ p: P1 }] });
  ok(badgeAll.indexOf('cnt') >= 0 && badgeAll.indexOf('始 1') >= 0 && badgeAll.indexOf('终 1') >= 0,
    '★ 治疗/开始/结束同一天三项都显示', badgeAll);
  ok(!/body\.slim \.cal-cell \.statrow\{display:none\}/.test(html), '★ 简洁版不再隐藏 statrow（开始/结束标注）');
  ok(/body\.slim \.cal-cell \.statrow\{display:flex/.test(html), '简洁版 statrow 显示为 flex 紧凑行');
  ok(/body\.slim \.cal-cell \.statrow \.b-start\{/.test(html) && /body\.slim \.cal-cell \.statrow \.b-end\{/.test(html),
    '简洁版始/终分别着色（蓝 / 红）');
  ok(/function calStatBadgesSlim[\s\S]*?s\.starting\.length[\s\S]*?s\.ending\.length/.test(html),
    '★ 简洁版 render 逻辑同时读取 starting/ending 人数');
  fire('cal-upcoming-toggle');
  ok(/id="calUpcoming">/.test(getEl('view').innerHTML), '点一下展开：calUpcoming 不再 hidden');
  fire('cal-upcoming-toggle');
  ok(/id="calUpcoming"\s+hidden/.test(getEl('view').innerHTML), '再点一下收回');

  view.tab = 'done'; render();
  const slimDone = getEl('view').innerHTML;
  ok(slimDone.indexOf('s-head') >= 0 && slimDone.indexOf('完成') >= 0, '完成页：简洁版头部渲染');
  ok(slimDone.indexOf('s-card') >= 0 || slimDone.indexOf('暂无归档') >= 0, '完成页：有卡片或空态');

  view.tab = 'ward'; render();

  /* ---------------- E. 简洁版患者详情 ---------------- */
  group('E. 简洁版：患者详情');
  fire('open-patient', { id: P2.id });
  ok(view.page === 'patient' && view.pid === P2.id, '进入患者详情');
  const slimPat = getEl('view').innerHTML;
  ok(slimPat.indexOf('s-hero') >= 0, '详情：hero 卡（s-hero）');
  ok(slimPat.indexOf('s-prog-num') >= 0, '详情：大数字进度（s-prog-num）');
  ok(slimPat.indexOf('s-kv') >= 0, '详情：两列参数表（s-kv）');
  ok(slimPat.indexOf(esc(P2.name)) >= 0 && slimPat.indexOf(esc(P2.diagnosis)) >= 0, '详情：姓名与诊断都在');
  ok(slimPat.indexOf('RT2026002') >= 0, '详情：住院号仍在 hero 副标题');
  ok(slimPat.indexOf('data-act="edit-patient"') >= 0, '★ 详情：仍有「编辑」入口');
  ok(slimPat.indexOf('data-act="bed-edit"') >= 0, '★ 详情：仍可快速改床号');
  ok(slimPat.indexOf('data-act="verify-edit"') >= 0, '★ 详情：仍可改放疗验证');
  ok(slimPat.indexOf('data-act="add-pause"') >= 0 && slimPat.indexOf('data-act="add-extra"') >= 0 &&
     slimPat.indexOf('data-act="add-boost"') >= 0 && slimPat.indexOf('data-act="add-stop"') >= 0,
     '★ 详情：中断/加照/加量/提前终止 四个按钮都在（收在折叠里）');
  ok(slimPat.indexOf('cal-wrap') >= 0, '详情：个人日历仍在');
  ok(slimPat.indexOf('治疗管理与概况') >= 0 || slimPat.indexOf('course') >= 0 || slimPat.indexOf('全程治疗时间轴') >= 0,
     '★ 详情：治疗管理 / 时间轴等后续区块仍在（两版共用）');
  ok(slimPat.indexOf('data-act="delete-patient"') >= 0, '★ 详情：删除患者入口仍在');

  /* 详情页的表单街（编辑弹层）与原版一致：点 edit-patient 能开弹层 */
  fire('edit-patient');
  ok(!!sheetCtx && sheetOpen === true, '详情「编辑」按钮能打开患者表单弹层');
  closeSheet();

  /* chrome：详情页不显示切换按钮 */
  ok(getEl('btnUiMode').hidden === true, '★ 详情页隐藏切换按钮（只在首页/标签页出现）');
  ok(getEl('btnBack').hidden === false && getEl('tabbar').hidden === true, '详情页：返回钮显示、标签栏隐藏');

  /* 无排程患者（老数据 / 未填开始日期）不崩 */
  group('E2. 边界：无排程 / 无床号');
  state.patients.push({ id: 'p-nosched', name: '无排程', status: '在治', diagnosis: '', sex: '', age: '' });
  state = normalize(state);
  view.pid = 'p-nosched'; render();
  const noSched = getEl('view').innerHTML;
  ok(noSched.indexOf('s-hero') >= 0, '无排程患者：简洁版详情能渲染');
  ok(noSched.indexOf('去填写') >= 0, '★ 无排程患者：仍给「去填写」入口');
  fire('edit-patient'); closeSheet();
  view.page = 'tab'; view.tab = 'ward'; render();
  ok(getEl('view').innerHTML.indexOf('无排程') >= 0, '无排程患者出现在在治列表且不崩');

  /* v0.22.1：详情 hero 的诊断要能换行完整显示（长诊断不被省略号截断） */
  group('E1. v0.22.1：详情诊断完整显示 / 床号居中 / 标签栏图标');
  fire('open-patient', { id: P2.id });
  view.uiMode = 'slim'; render();
  ok(view.page === 'patient' && uiSlim(), '重新进入简洁版详情（隔离 E2 的无排程状态）');
  ok(/\.s-hero \.s-dg\{[^}]*white-space:normal/.test(html), '★ 详情 hero 的诊断样式允许换行（white-space:normal）');
  ok(/\.s-hero \.s-dg\{[^}]*overflow:visible/.test(html), '★ 详情 hero 的诊断样式不裁剪（overflow:visible）');
  ok(/\.s-hero \.s-dg\{[^}]*text-overflow:clip/.test(html), '★ 详情 hero 的诊断样式不使用省略号');
  const longDx = '右肺上叶腺癌 T2N1M0 ⅡB期 · 术后辅助 · 既往手术：肺叶切除术 · 既往内分泌治疗：他莫昔芬 5 年 · 合并高血压3级';
  const saveDx = P2.diagnosis;
  getPatient(P2.id).diagnosis = longDx; view.page = 'tab'; view.pid = null; render(); fire('open-patient', { id: P2.id });
  const patLong = getEl('view').innerHTML;
  ok(patLong.indexOf(esc(longDx)) >= 0, '★ 长诊断在详情页完整输出（不截断字符串）');
  ok(getPatient(P2.id).diagnosis === longDx, '★ 诊断字段本身未被裁切（只改呈现，不改数据）');
  ok(patLong.indexOf('s-hero') >= 0, '★ 详情 hero 仍存在');
  P2.diagnosis = saveDx; fire('open-patient', { id: P2.id });
  /* 床号标签在简洁版里文字居中 */
  ok(/body\.slim \.pbed\{[^}]*text-align:center/.test(html), '★ 简洁版床号标签 text-align:center');
  ok(/body\.slim \.pbed\{[^}]*align-items:center/.test(html), '★ 简洁版床号标签 flex 居中（多行也居中）');
  ok(/body\.slim \.pbed \.n\{[^}]*text-align:center/.test(html), '★ 床号主号居中');
  ok(/body\.slim \.pbed \.u\{[^}]*text-align:center/.test(html), '★ 床号小字居中');
  view.page = 'tab'; view.tab = 'ward'; render();
  ok(getEl('view').innerHTML.indexOf('class="pbed"') >= 0, '在治页床号标签（.pbed）仍在');
  /* 标签栏图标：不再用 emoji，换成线性 SVG */
  const navHtml = html.match(/<nav class="tabbar"[\s\S]*?<\/nav>/)[0];
  ok(navHtml.indexOf('<svg') >= 0, '★ 标签栏图标换成内联 SVG');
  ok(navHtml.indexOf('📌') < 0 && navHtml.indexOf('🏥') < 0 && navHtml.indexOf('📅') < 0 && navHtml.indexOf('📁') < 0, '★ 标签栏不再用 emoji 图标');
  ok((navHtml.match(/data-tab=/g) || []).length === 4, '四个标签按钮一个不少');
  ok(['todo', 'ward', 'cal', 'done'].every(t => navHtml.indexOf('data-tab="' + t + '"') >= 0), '四个 data-tab 原样保留');
  ok(navHtml.indexOf('id="dotTodo"') >= 0 && navHtml.indexOf('id="dotWard"') >= 0, '待办/在治红点仍保留');
  ok(/\.tabbar button \.ico svg\{[^}]*stroke:currentColor/.test(html), '★ 图标描边跟随文字颜色（选中变主题色）');


  /* ---------------- F. 切回原版，数据与存储键审计 ---------------- */
  group('F. 数据安全审计');
  const beforeKeys = keys().slice().sort();
  const jsonBefore = snapState();
  fire('ui-toggle');               // → classic
  ok(view.uiMode === 'classic', '回到原版');
  view.tab = 'todo'; render(); view.tab = 'cal'; render(); view.tab = 'done'; render(); view.tab = 'ward'; render();
  fire('ui-toggle');               // → slim
  view.tab = 'todo'; render(); view.tab = 'cal'; render(); view.tab = 'done'; render(); view.tab = 'ward'; render();
  const jsonAfter = snapState();
  ok(jsonAfter === jsonBefore, '★★ 两种模式轮流渲染全部标签页后 state 仍然不变');
  const addedKeys = keys().filter(k => beforeKeys.indexOf(k) < 0);
  ok(addedKeys.every(k => k === UI_MODE_KEY || k === LS_KEY || k.indexOf(SNAP_PREFIX) === 0),
    '★ 没有新增计划外的存储键', addedKeys);
  ok(keys().filter(k => /slim|theme|skin|uimode/i.test(k)).length <= 1,
    '★ 与界面模式相关的键只有一个（radiotherapy.uimode）', keys());
  const raw = store[LS_KEY] || '';
  ok(raw.indexOf('"slim"') < 0 && raw.indexOf('uiMode') < 0 && raw.indexOf('uimode') < 0,
    '★★ 模式没有写进 radiotherapy.v1（患者数据里没有模式字段）');
  ok(JSON.stringify(state).indexOf('slim') < 0, '★ state 里没有模式痕迹');

  /* ---------------- G. 持久化：重开应用读回上次选择 ---------------- */
  group('G. 重开应用（重新 load 模式）');
  store[UI_MODE_KEY] = 'slim';
  view.uiMode = undefined;
  uiModeLoad();
  ok(view.uiMode === 'slim', '★ 重新打开应用：读回上次选的简洁版');
  store[UI_MODE_KEY] = 'weird-value';
  uiModeLoad();
  ok(view.uiMode === 'classic', '★ 存储被写脏（非 slim）时安全回落 classic，不崩不白屏');
  delete store[UI_MODE_KEY];
  uiModeLoad();
  ok(view.uiMode === 'classic', '没有该键（首次安装 / 老用户）→ classic');

  console.log('');
  console.log('通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  process.exit(fail ? 1 : 0);
})();
