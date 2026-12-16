/* 安卓系统返回键 / 侧滑返回（v0.20.0）回归测试
   用法：node test-backnav.js

   验证的是「系统返回键 = 回上一级，而不是退出应用」：
   用一个**贴近真实浏览器**的 History 桩（pushState / replaceState / back / go /
   popstate 事件）驱动应用，断言每次「按返回」之后界面落在哪一页/哪一层弹层。

   ★ 为什么要自己打桩：Node 里没有 history / popstate。
     桩要忠实还原两条浏览器事实，否则测出来的是假的：
       ① pushState 会**截断前进分支**（历史指针后面的记录全丢）；
       ② go/back 是**异步**的（下一轮事件循环才派发 popstate）。
     所以下面的「按返回」用 tick() 把异步队列跑完再断言。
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

/* ---------- DOM 桩（沿用 test-buttons 的方式，按 id 缓存可回读内容） ---------- */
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
global.document = {
  getElementById(id) { return getEl(id); },
  querySelectorAll() { return []; }, querySelector() { return null; },
  createElement() { return makeEl(); },
  body: { appendChild() { }, removeChild() { } },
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
const _setTimeout = setTimeout, _clearTimeout = clearTimeout;
global.setInterval = () => 0; global.clearInterval = () => { };

/* ---------- History 桩 ----------
   entries: 历史记录数组（像浏览器那样整条保存 state 的深拷贝）
   ptr:     当前处在 entries 的哪个下标
   事件派发是异步的（setTimeout 0），与现实一致。 */
const Hist = (function () {
  let entries = [{ state: null }], ptr = 0, pending = [];
  function sched(fn) { pending.push(fn); }
  return {
    get length() { return entries.length; },
    get state() { return entries[ptr] ? entries[ptr].state : null; },
    reset() { entries = [{ state: null }]; ptr = 0; pending = []; },
    _ptr() { return ptr; },
    _entries() { return entries; },
    pushState(st) {
      entries = entries.slice(0, ptr + 1);          /* ① 截断前进分支 */
      entries.push({ state: st === undefined ? null : JSON.parse(JSON.stringify(st)) });
      ptr = entries.length - 1;
    },
    replaceState(st) {
      entries[ptr] = { state: st === undefined ? null : JSON.parse(JSON.stringify(st)) };
    },
    go(d) {
      const np = ptr + d;
      if (np < 0 || np >= entries.length) return;  /* 越界：浏览器什么都不做（现实里退出应用） */
      ptr = np;
      sched(() => { (winHandlers.popstate || []).forEach(fn => fn({ state: entries[ptr] && entries[ptr].state })); });
    },
    back() { this.go(-1); },
    /* 把异步队列跑完（模拟时间流逝） */
    flush() { while (pending.length) { const f = pending.shift(); f(); } }
  };
})();
global.history = {
  get length() { return Hist.length; }, get state() { return Hist.state; },
  pushState(s) { Hist.pushState(s); }, replaceState(s) { Hist.replaceState(s); },
  go(d) { Hist.go(d); }, back() { Hist.back(); },
  forward() { Hist.go(1); }
};
global.addEventListener = function (ev, fn) { (winHandlers[ev] = winHandlers[ev] || []).push(fn); };
global.removeEventListener = function () { };

/* 让 220ms 收尾的 setTimeout 同步执行（否则弹层状态要等好几百毫秒才能断言） */
global.setTimeout = _setTimeout; global.clearTimeout = _clearTimeout;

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

/* 按一次「系统返回键」：后退一级 + 跑完异步事件 */
function sysBack() { try { history.back(); } catch (e) { } Hist.flush(); }
function settle() { navSettle(); }
function pressTab(tab) { view.tab = tab; render(); }
/* 用真实点击委托触发一个动作 */
function fire(act, data) {
  const el = makeEl(); el.dataset.act = act; Object.assign(el.dataset, data || {});
  if (clickHandler) clickHandler({ target: el });
}
/* 等待 220ms 的弹层收尾定时器真正跑完（用真 setTimeout，等一小段） */
function wait(ms) { return new Promise(r => _setTimeout(r, ms || 260)); }

(async function main() {
  console.log('========== 安卓返回键（v0.20.0） ==========');

  /* 从「刚打开应用」开始：History 只有一条 */
  Hist.reset();
  state = buildDemoState();
  view.page = 'tab'; view.tab = 'ward'; view.pid = null;
  bind();
  render();
  /* 模拟 init() 的收尾：navBoot（这里直接调用源码里的同名函数） */
  navBoot();
  await wait(20);

  const P1 = state.patients[0], P2 = state.patients[1];
  function nowSnap() { return { page: view.page, tab: view.page === 'tab' ? view.tab : null, pid: view.page === 'patient' ? view.pid : null, sheet: !!sheetOpen }; }

  /* ---------------- A. 首屏按返回：没有上一级（交给系统退出） ---------------- */
  group('A. 刚打开应用（栈底）');
  ok(navStack !== null && navStack.length === 1, '首屏：快照栈只有 1 层（应用启动那一条）', navStack && navStack.length);
  ok(Hist.length === 1, '首屏：history 只有 1 条', Hist.length);
  ok(nowSnap().page === 'tab' && nowSnap().tab === 'ward', '首屏停在「在治」');
  /* 栈底按返回：history.back 越界 → 什么都不发生（浏览器里就是退出应用） */
  sysBack();
  ok(view.page === 'tab' && view.tab === 'ward', '栈底按返回不崩、界面不跑飞', nowSnap());

  /* ---------------- B. 换标签不压层（但 tag 要有「回得去」的感觉） ---------------- */
  group('B. 换标签');
  pressTab('todo');
  pressTab('cal');
  ok(view.tab === 'cal', '现在在「日历」');
  ok(navStack.length === 1 && Hist.length === 1, '★ 换标签不往历史里压记录（否则要按 4 次返回才退出应用）',
    [navStack.length, Hist.length]);

  /* ---------------- C. 点患者卡进详情 → 返回回原标签页 ---------------- */
  group('C. 进入患者详情页');
  pressTab('ward');
  fire('open-patient', { id: P1.id });
  ok(view.page === 'patient' && view.pid === P1.id, '已进入患者详情页', nowSnap());
  ok(Hist.length === 2 && navStack.length === 2, '★ 进入详情页压了 1 条历史', [Hist.length, navStack.length]);
  sysBack();
  ok(view.page === 'tab' && view.tab === 'ward', '★★ 系统返回键：从详情页回到「在治」页（而不是退出应用）', nowSnap());
  ok(Hist.length === 2 && Hist._ptr() === 0, '返回后历史指针回到栈底那条', [Hist.length, Hist._ptr()]);
  ok(getEl('tabbar').hidden === false && getEl('btnBack').hidden === true, '回到 tab 页：标签栏恢复、返回钮隐藏');

  /* ---------------- D. 从「日历」点进去，返回回「日历」 ---------------- */
  group('D. 从别的标签页进详情');
  pressTab('cal');
  fire('open-patient', { id: P2.id });
  ok(view.page === 'patient' && view.pid === P2.id, '从日历页进详情：成功');
  sysBack();
  ok(view.page === 'tab' && view.tab === 'cal', '★★ 返回回到进入前的那个标签页（日历）', nowSnap());

  /* ---------------- E. 设置页 → 返回回原标签页 ---------------- */
  group('E. 设置页');
  group('E. 设置页（走真实监听 btnData）');
  pressTab('ward');
  /* 桩里 addEventListener 是空操作，拿不到 btnData 的点击监听 → 用与监听回调等价的动作 */
  view.page = 'settings'; view.pid = null; render();
  ok(view.page === 'settings', '进入设置页');
  ok(Hist.length === 2, '★ 进设置页压了 1 条历史', Hist.length);
  sysBack();
  ok(view.page === 'tab' && view.tab === 'ward', '★★ 系统返回键：从设置页回到「在治」页', nowSnap());
  ok(Hist.length === 2, '返回后历史里没有留下多余条目', Hist.length);

  /* ---------------- F. 弹层：打开 → 返回 → 关掉（不退出应用、不换页） ---------------- */
  group('F. 弹层（在治页点「添加患者」）');
  pressTab('ward');
  fire('add-patient');
  ok(!!sheetCtx && sheetOpen === true, '「添加患者」弹层已打开');
  ok(Hist.length === 2, '★ 打开弹层压了 1 条历史', Hist.length);
  sysBack();
  ok(sheetOpen === false, '★★ 系统返回键：弹层被收起', sheetOpen);
  ok(view.page === 'tab' && view.tab === 'ward', '★★ 返回只关弹层，页面仍停在原处（不是退出应用）', nowSnap());
  ok(Hist.length === 2, '返回后历史里没有留下弹层那一条', Hist.length);
  await wait();

  /* ---------------- G. 弹层里进详情：弹层被关，详情是新的一级 ---------------- */
  group('G. 弹层里点「查看」进详情');
  pressTab('cal');
  view.calY = 2026; view.calM = 10;
  fire('cal-day', { date: '2026-10-20' });
  ok(!!sheetCtx && sheetOpen === true, '日历某天弹层已打开');
  ok(Hist.length === 2, '打开日历弹层压了一层', Hist.length);
  /* 弹层里「查看」→ 详情页 */
  const pidInSheet = state.patients[0].id;
  fire('open-patient', { id: pidInSheet });
  await wait(5);                                   /* 等 closeSheet 的落定对齐（setTimeout 0） */
  ok(view.page === 'patient' && view.pid === pidInSheet, '弹层里点「查看」进了详情页', nowSnap());
  ok(sheetOpen === false, '弹层被关掉');
  ok(Hist.length === 2, '★ 弹层那层被替换成详情页（不是叠两层：不会 详情→弹层→日历 这样绕）', Hist.length);
  sysBack();
  ok(view.page === 'tab' && view.tab === 'cal', '★★ 返回：从详情回到「日历」页', nowSnap());
  await wait();

  /* ---------------- H. 多层：tab → 详情 → 弹层 → 返回 ×3 逐级退 ---------------- */
  group('H. 多层逐级返回');
  pressTab('ward');
  fire('open-patient', { id: P1.id });
  ok(view.page === 'patient', '① 进详情');
  fire('edit-patient');
  await wait(5);
  ok(!!sheetCtx && sheetOpen === true, '② 打开「编辑患者」弹层');
  ok(Hist.length === 3, '此时历史共 3 条（栈底 + 详情 + 弹层）', Hist.length);
  sysBack();
  ok(sheetOpen === false && view.page === 'patient' && view.pid === P1.id, '③ 返回#1：关弹层，仍在详情页', nowSnap());
  await wait();
  sysBack();
  ok(view.page === 'tab' && view.tab === 'ward', '④ 返回#2：回「在治」页', nowSnap());
  sysBack();
  ok(view.page === 'tab' && view.tab === 'ward', '⑤ 返回#3（栈底）：不再变（交给系统退出）', nowSnap());
  ok(Hist.length === 3 && Hist._ptr() === 0, '历史指针在栈底', [Hist.length, Hist._ptr()]);

  /* ---------------- I. 返回后重新进入：不留多余的「前进」分支 ---------------- */
  group('I. 返回后再进别处');
  pressTab('cal');
  fire('open-patient', { id: P2.id });
  sysBack();
  ok(view.tab === 'cal', '从日历进详情、再返回 → 回日历');
  pressTab('todo');
  fire('open-patient', { id: P2.id });
  ok(Hist.length === 2, '★ 返回后换标签页再进详情：历史不累积旧的「前进」分支', Hist.length);
  sysBack();
  ok(view.tab === 'todo', '返回回「待办」', nowSnap());

  /* ---------------- J. 顶部 ‹ 按钮 = 系统返回（同一套逻辑） ---------------- */
  group('J. 顶部 ‹ 按钮');
  pressTab('ward');
  fire('open-patient', { id: P1.id });
  navBack();
  Hist.flush();
  ok(view.page === 'tab' && view.tab === 'ward', '★ 点顶部 ‹：等同返回上一级', nowSnap());
  fire('open-patient', { id: P1.id });
  fire('edit-patient');
  navBack(); Hist.flush(); await wait(5);
  ok(sheetOpen === false && view.page === 'patient', '弹层开着时点 ‹：先关弹层', nowSnap());
  navBack(); Hist.flush();
  ok(view.page === 'tab' && view.tab === 'ward', '再点 ‹：回上一页', nowSnap());

  /* ---------------- J2. 全局 AI 对话页（v0.21.0）：独立一层，返回回原页 ---------------- */
  group('J2. AI 对话页（v0.21.0）');
  pressTab('cal');
  view.calY = 2026; view.calM = 10; render();
  /* 顶部 💬 的点击监听在桩里是空操作 → 用与其回调等价的状态切换 */
  view.page = 'aichat'; render();
  ok(view.page === 'aichat', '进入 AI 对话页');
  ok(Hist.length === 2, '★ 进对话页压了 1 条历史', Hist.length);
  sysBack();
  ok(view.page === 'tab' && view.tab === 'cal', '★★ 系统返回键：从 AI 对话页回到原标签页（日历）', nowSnap());
  ok(getEl('btnAi').hidden === false, '回到标签页后 💬 恢复显示');
  /* 从患者详情进对话页再返回：必须回到**同一位患者**的详情，而不是列表 */
  pressTab('ward');
  fire('open-patient', { id: P1.id });
  view.page = 'aichat'; render();
  ok(Hist.length === 3, '详情 → 对话页：再压 1 层', Hist.length);
  ok(getEl('btnBack').hidden === false && getEl('tabbar').hidden === true, '对话页：‹ 可见、标签栏隐藏');
  sysBack();
  ok(view.page === 'patient' && view.pid === P1.id, '★★ 从对话页返回：回到原患者详情（pid 不丢）', nowSnap());
  sysBack();
  ok(view.page === 'tab' && view.tab === 'ward', '再返回：回到标签页', nowSnap());

  /* ---------------- K. 数据兼容：不新增任何 localStorage 键 ---------------- */
  group('K. 不碰本机数据');
  ok(!Object.keys(store).some(k => /nav|history/i.test(k)), '★ 没有写入任何导航相关的 localStorage 键', Object.keys(store));
  ok(!('nav' in state) && !('navStack' in state), '★ state 里没有新增字段（导出/合并/同步全不受影响）');

  /* ---------------- L. 无 History API 环境（旧宿主）时降级 ---------------- */
  group('L. 旧宿主：没有 history / pushState');
  {
    const saveHist = global.history;
    global.history = undefined;
    let threw = false;
    try {
      pressTab('ward'); view.page = 'patient'; view.pid = P1.id; render();
      openSheet({ title: 't', body: 'x', actions: [] }); closeSheet();
      view.page = 'tab'; render();
    } catch (e) { threw = true; }
    ok(!threw, '★ 没有 history 对象时：进详情、开关弹层都不报错（自动降级）', threw);
    global.history = saveHist;
    Hist.reset(); navStack = null; navBuilt = false; navIdx = 0;
    view.page = 'tab'; view.tab = 'ward'; view.pid = null; render(); navBoot();
  }

  console.log('');
  console.log('========================================');
  console.log('通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  console.log('========================================');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
