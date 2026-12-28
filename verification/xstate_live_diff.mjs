import fs from 'node:fs';
import { machineFromJSON, createSystem, SimulatedClock } from 'xstate';

const file = process.argv[2] || 'xstate/conformance_tests.blood';
const verbose = process.argv.includes('--verbose');
const maxShow = Number((process.argv.find(a => a.startsWith('--show=')) || '--show=12').split('=')[1]);
const raw = fs.readFileSync(file, 'utf8');
const chunks = raw.split(/\ntest "/).slice(1);

function isObj(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
function clone(v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); }
function isExprJson(v) {
  if (!isObj(v)) return false;
  if (Object.prototype.hasOwnProperty.call(v, 'literal')) return true;
  if (typeof v.path === 'string') return true;
  if (typeof v.op === 'string') return true;
  if (Object.prototype.hasOwnProperty.call(v, 'object')) return true;
  if (Array.isArray(v.list)) return true;
  return isObj(v.object);
}
const OP_ALIASES = {
  'add':'add','+':'add','sub':'sub','-':'sub','mul':'mul','*':'mul','div':'div','/':'div',
  'mod':'mod','%':'mod','eq':'eq','==':'eq','ne':'ne','!=':'ne','lt':'lt','<':'lt',
  'le':'le','<=':'le','gt':'gt','>':'gt','ge':'ge','>=':'ge','and':'and','&&':'and',
  'or':'or','||':'or','not':'not','!':'not','neg':'neg','concat':'concat','len':'len','coalesce':'coalesce','??':'coalesce'
};
function normOp(op) { return OP_ALIASES[op] || 'eq'; }
function bloodTruthy(v) {
  if (v === null || v === undefined) return false;
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0 && !Number.isNaN(v);
  if (typeof v === 'string') return v.length > 0;
  return true;
}
function valueStr(v) {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'number') return String(v);
  if (typeof v === 'string') return v;
  return JSON.stringify(v);
}
function pathWalk(root, path) {
  if (path === '') return root === undefined ? null : clone(root);
  let cur = root;
  for (const part of path.split('.')) {
    if (part === '') continue;
    if (!isObj(cur) || !Object.prototype.hasOwnProperty.call(cur, part)) return null;
    cur = cur[part];
  }
  return cur === undefined ? null : clone(cur);
}
function valueLen(v) {
  if (v === null || v === undefined) return 0;
  if (typeof v === 'string' || Array.isArray(v)) return v.length;
  if (isObj(v)) return Object.keys(v).length;
  return 0;
}
function valueEq(a, b) {
  if (a === null && b === null) return true;
  if (typeof a === 'number' && typeof b === 'number') return a === b;
  if (typeof a !== typeof b) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!valueEq(a[i], b[i])) return false;
    return true;
  }
  if (isObj(a) && isObj(b)) {
    const ak = Object.keys(a), bk = Object.keys(b);
    if (ak.length !== bk.length) return false;
    for (let i = 0; i < ak.length; i++) {
      if (ak[i] !== bk[i]) return false;
      if (!valueEq(a[ak[i]], b[bk[i]])) return false;
    }
    return true;
  }
  return a === b;
}
function compareValues(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return a < b ? -1 : a > b ? 1 : 0;
  const sa = valueStr(a), sb = valueStr(b);
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}
function evalExpr(expr, scope, output, params) {
  if (expr === null || expr === undefined) return expr === undefined ? null : expr;
  if (!isObj(expr)) return clone(expr);
  if (Object.prototype.hasOwnProperty.call(expr, 'literal')) return clone(expr.literal);
  if (typeof expr.path === 'string') {
    const p = expr.path;
    if (p === 'context') return clone(scope.context ?? {});
    if (p === 'event') return clone(scope.event ?? {});
    if (p === 'event.type') return scope.event?.type ?? '';
    if (p === 'output') return clone(output ?? null);
    if (p === 'params') return clone(params ?? null);
    if (p.startsWith('context.')) return pathWalk(scope.context ?? {}, p.slice(8));
    if (p.startsWith('event.')) return pathWalk(scope.event ?? {}, p.slice(6));
    if (p.startsWith('output.')) return pathWalk(output ?? null, p.slice(7));
    if (p.startsWith('params.')) return pathWalk(params ?? null, p.slice(7));
    return pathWalk(scope.context ?? {}, p);
  }
  if (typeof expr.op === 'string') {
    const op = normOp(expr.op);
    const args = Array.isArray(expr.args) ? expr.args : [];
    const ev = i => evalExpr(args[i], scope, output, params);
    const n = args.length;
    if (op === 'not') return !bloodTruthy(n ? ev(0) : null);
    if (op === 'neg') {
      if (!n) return null;
      const v = ev(0);
      if (typeof v === 'number') return -v;
      if (typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v))) return -Number(v);
      return null;
    }
    if (op === 'len') return valueLen(n ? ev(0) : null);
    if (op === 'coalesce') {
      for (let i = 0; i < n; i++) { const v = ev(i); if (v !== null) return v; }
      return null;
    }
    if (op === 'and') {
      for (let i = 0; i < n; i++) if (!bloodTruthy(ev(i))) return false;
      return true;
    }
    if (op === 'or') {
      for (let i = 0; i < n; i++) if (bloodTruthy(ev(i))) return true;
      return false;
    }
    if (op === 'concat') {
      let s = '';
      for (let i = 0; i < n; i++) s += valueStr(ev(i));
      return s;
    }
    if (op === 'add') {
      if (!n) return null;
      const vals = [];
      for (let i = 0; i < n; i++) vals.push(ev(i));
      if (vals.some(v => typeof v === 'string')) return vals.map(valueStr).join('');
      let sum = 0;
      for (const v of vals) {
        if (typeof v !== 'number') return null;
        sum += v;
      }
      return sum;
    }
    if (!n) return null;
    const a = ev(0);
    if (n === 1) return a;
    const b = ev(1);
    if (op === 'sub') return (typeof a === 'number' && typeof b === 'number') ? a - b : null;
    if (op === 'mul') return (typeof a === 'number' && typeof b === 'number') ? a * b : null;
    if (op === 'div') {
      if (typeof a !== 'number' || typeof b !== 'number' || b === 0) return null;
      return a / b;
    }
    if (op === 'mod') {
      if (typeof a !== 'number' || typeof b !== 'number' || b === 0) return null;
      return a % b;
    }
    if (op === 'eq') return valueEq(a, b);
    if (op === 'ne') return !valueEq(a, b);
    if (op === 'lt') return compareValues(a, b) < 0;
    if (op === 'le') return compareValues(a, b) <= 0;
    if (op === 'gt') return compareValues(a, b) > 0;
    if (op === 'ge') return compareValues(a, b) >= 0;
    return null;
  }
  if (isObj(expr.object)) {
    const out = {};
    for (const [k, v] of Object.entries(expr.object)) out[k] = evalExpr(v, scope, output, params);
    return out;
  }
  if (Array.isArray(expr.list)) return expr.list.map(x => evalExpr(x, scope, output, params));
  return clone(expr);
}
function setPath(base, path, value) {
  if (path === '') return clone(value);
  const parts = path.split('.');
  function go(cur, idx) {
    if (idx >= parts.length) return clone(value);
    const key = parts[idx];
    const out = {};
    if (isObj(cur)) for (const [k, v] of Object.entries(cur)) if (k !== key) out[k] = clone(v);
    out[key] = idx + 1 < parts.length ? go(isObj(cur) && Object.prototype.hasOwnProperty.call(cur, key) ? cur[key] : null, idx + 1) : clone(value);
    return out;
  }
  return go(base, 0);
}
function mergeContext(base, patch) {
  if (isObj(base) && isObj(patch)) {
    const out = clone(base);
    for (const [k, v] of Object.entries(patch)) out[k] = clone(v);
    return out;
  }
  if (isObj(base)) return clone(base);
  if (isObj(patch)) return clone(patch);
  return {};
}
function parseDelayMs(s) {
  if (typeof s === 'number') return s >= 0 ? Math.trunc(s) : 0;
  if (typeof s !== 'string') return null;
  const k = s.trim();
  if (!k) return null;
  if (/^\d+$/.test(k)) return Number(k);
  if (/^\d*\.?\d+$/.test(k)) { const f = Number(k); return f >= 0 ? Math.trunc(f) : null; }
  if (/^\d+ms$/i.test(k)) return Number(k.slice(0, -2));
  if (/^\d*\.?\d+[sS]$/.test(k)) return Math.trunc(Number(k.slice(0, -1)) * 1000);
  const iso = /^P(?:(\d+(?:[.,]\d+)?)W)?(?:(\d+(?:[.,]\d+)?)D)?(?:T(?:(\d+(?:[.,]\d+)?)H)?(?:(\d+(?:[.,]\d+)?)M)?(?:(\d+(?:[.,]\d+)?)S)?)?$/i.exec(k);
  if (iso) {
    const mult = [604800000, 86400000, 3600000, 60000, 1000];
    let total = 0, any = false;
    for (let i = 0; i < 5; i++) if (iso[i + 1] !== undefined) {
      const v = Number(iso[i + 1].replace(',', '.'));
      if (!Number.isFinite(v)) return null;
      total += v * mult[i]; any = true;
    }
    return any ? Math.trunc(total) : null;
  }
  let i = 0, total = 0, prev = Infinity, saw = false;
  const n = k.length;
  while (i < n) {
    let num = '', digits = 0;
    while (i < n && k[i] >= '0' && k[i] <= '9') { num += k[i++]; digits++; }
    let hasDot = false;
    if (i < n && k[i] === '.') {
      hasDot = true;
      if (!digits) num += '0';
      num += '.';
      i++;
      let frac = 0;
      while (i < n && k[i] >= '0' && k[i] <= '9') { num += k[i++]; frac++; }
      if (!frac) return null;
    }
    if (!digits && !hasDot) return null;
    if (i >= n) return null;
    let unitLen = 1, mult = 0;
    if (k[i] === 'm' && i + 1 < n && k[i + 1] === 's') { mult = 1; unitLen = 2; }
    else if (k[i] === 'h') mult = 3600000;
    else if (k[i] === 'm') mult = 60000;
    else if (k[i] === 's') mult = 1000;
    else return null;
    i += unitLen;
    if (mult >= prev) return null;
    if (hasDot && i < n) return null;
    prev = mult;
    total += Number(num) * mult;
    saw = true;
  }
  return saw ? Math.trunc(total) : null;
}

function parseGuard(v) {
  if (v === null || v === undefined) return { kind: 'always' };
  if (typeof v === 'string') return { kind: 'named', name: v, params: null };
  if (typeof v === 'boolean') return v ? { kind: 'always' } : { kind: 'expr', expr: { literal: false } };
  if (!isObj(v)) return { kind: 'always' };
  if (Object.prototype.hasOwnProperty.call(v, 'when')) return parseGuard(v.when);
  if (typeof v.in === 'string') return { kind: 'in', state: v.in };
  if (Object.prototype.hasOwnProperty.call(v, 'expr')) return { kind: 'expr', expr: v.expr };
  if (Object.prototype.hasOwnProperty.call(v, 'always')) return { kind: 'always' };
  if (typeof v.type === 'string') {
    const ty = v.type;
    if (ty === '@xstate.not' || ty === 'not') {
      const inner = isObj(v.params) && 'guard' in v.params ? v.params.guard : v.guard;
      return { kind: 'not', inner: parseGuard(inner) };
    }
    if (ty === '@xstate.stateIn' || ty === 'stateIn') {
      let sid = isObj(v.params) && typeof v.params.stateId === 'string' ? v.params.stateId : (typeof v.stateId === 'string' ? v.stateId : '');
      if (sid && !sid.startsWith('#')) sid = '#' + sid;
      return { kind: 'in', state: sid };
    }
    if (ty === 'and' || ty === 'or') {
      let list = Array.isArray(v.guards) ? v.guards : (isObj(v.params) && Array.isArray(v.params.guards) ? v.params.guards : []);
      return { kind: ty, guards: list.map(parseGuard) };
    }
    if (ty === 'expr') return { kind: 'expr', expr: v.expr };
    if (ty === 'always') return { kind: 'always' };
    if (ty === 'in' && typeof v.state === 'string') return { kind: 'in', state: v.state };
    return { kind: 'named', name: ty, params: Object.prototype.hasOwnProperty.call(v, 'params') ? v.params : null };
  }
  return { kind: 'expr', expr: v };
}
function evalGuardObj(g, scope, blood, params, depth = 0) {
  if (depth > 64) return false;
  if (g.kind === 'always') return true;
  if (g.kind === 'expr') return bloodTruthy(evalExpr(g.expr, scope, null, params));
  if (g.kind === 'in') return activeMatches(scope, g.state);
  if (g.kind === 'not') return !evalGuardObj(g.inner, scope, blood, params, depth + 1);
  if (g.kind === 'and') {
    for (const x of g.guards) if (!evalGuardObj(x, scope, blood, params, depth + 1)) return false;
    return true;
  }
  if (g.kind === 'or') {
    for (const x of g.guards) if (evalGuardObj(x, scope, blood, params, depth + 1)) return true;
    return false;
  }
  if (g.kind === 'named') {
    const def = blood.guardsRaw && Object.prototype.hasOwnProperty.call(blood.guardsRaw, g.name) ? blood.guardsRaw[g.name] : undefined;
    if (def === undefined) return false;
    const pv = g.params === null ? null : evalExpr(g.params, scope, null, params);
    return evalGuardObj(parseGuard(def), scope, blood, pv, depth + 1);
  }
  return false;
}
function activeMatches(scope, pattern) {
  if (!pattern) return false;
  const snap = scope.self && typeof scope.self.getSnapshot === 'function' ? scope.self.getSnapshot() : null;
  if (!snap) return false;
  try {
    if (typeof snap.matches === 'function' && snap.matches(pattern)) return true;
  } catch {}
  const val = snap.value;
  function matchValue(v, parts, idx) {
    if (idx >= parts.length) return true;
    const part = parts[idx];
    if (typeof v === 'string') return idx === parts.length - 1 && v === part;
    if (isObj(v)) {
      if (!Object.prototype.hasOwnProperty.call(v, part)) return false;
      const child = v[part];
      if (idx === parts.length - 1) return typeof child === 'string' || child === undefined || (isObj(child) && Object.keys(child).length === 0);
      return matchValue(child, parts, idx + 1);
    }
    return false;
  }
  if (pattern.startsWith('#')) {
    // No config index here; snapshot.matches handles explicit ids.
    return false;
  }
  return matchValue(val, pattern.split('.'), 0);
}

function wrapGuard(g) { return { '@code': JSON.stringify({ $guard: g }), '@lang': 'blood' }; }
function wrapExpr(expr, kind = 'expr') { return { '@code': JSON.stringify({ $expr: expr, $kind: kind }), '@lang': 'blood' }; }
function wrapAction(a) { return { '@code': JSON.stringify({ $action: a }), '@lang': 'blood' }; }
function wrapActions(actions) {
  if (actions === undefined) return undefined;
  const arr = Array.isArray(actions) ? actions : [actions];
  return arr.map(wrapAction);
}
function wrapOutput(expr, statePath, root) {
  return { '@code': JSON.stringify({ $output: { expr, statePath, root } }), '@lang': 'blood' };
}
function transformTimeout(v) {
  if (typeof v === 'number' || typeof v === 'string') return v;
  if (isObj(v)) {
    if (Object.prototype.hasOwnProperty.call(v, 'duration')) {
      if (isExprJson(v.duration)) return wrapExpr(v.duration, 'delay');
      return wrapExpr({ $duration: v.duration }, 'delay');
    }
    if (isExprJson(v)) return wrapExpr(v, 'delay');
  }
  return v;
}
function transformDelays(delays) {
  if (!isObj(delays)) return undefined;
  const out = {};
  for (const [k, v] of Object.entries(delays)) {
    if (typeof v === 'number' || typeof v === 'string') out[k] = v;
    else if (isObj(v) && Object.prototype.hasOwnProperty.call(v, 'duration')) {
      out[k] = { duration: isExprJson(v.duration) ? wrapExpr(v.duration, 'expr') : v.duration };
    } else if (isExprJson(v)) out[k] = { duration: wrapExpr(v, 'expr') };
    else out[k] = v;
  }
  return out;
}
function transformRoute(route) {
  if (route === true || route === false || !isObj(route)) return route;
  if (Object.keys(route).length === 0) return {};
  return { '@code': JSON.stringify({ $route: route }), '@lang': 'blood' };
}
function transformTransition(t, blood, path) {
  if (t === null || t === false) return { reject: [{ type: 'blood.forbidden' }] };
  if (typeof t === 'string') return { target: t };
  if (Array.isArray(t)) return t.map(x => transformTransition(x, blood, path));
  if (!isObj(t)) return t;
  const out = {};
  for (const key of ['target', 'matches', 'reenter', 'description']) {
    if (t[key] !== undefined) out[key] = clone(t[key]);
  }
  if (t.forbidden === true) out.reject = [{ type: 'blood.forbidden' }];
  if (t.reject !== undefined) out.reject = clone(t.reject);
  if (t.guard !== undefined) out.guard = wrapGuard(t.guard);
  if (t.actions !== undefined) out.actions = wrapActions(t.actions);
  if (t.context !== undefined) out.context = wrapExpr(t.context, 'transitionContext');
  return out;
}
function transformTransitions(v, blood, path) {
  if (Array.isArray(v)) return v.map(x => transformTransition(x, blood, path));
  return transformTransition(v, blood, path);
}
function transformChoice(choice, blood, path) {
  if (!Array.isArray(choice)) return choice;
  return choice.map((b, i) => {
    if (!isObj(b)) return b;
    const out = {};
    const cond = b.guard !== undefined ? b.guard : b.when;
    if (cond !== undefined) out.when = wrapGuard(cond);
    if (b.target !== undefined) out.target = clone(b.target);
    if (b.context !== undefined) out.context = wrapExpr(b.context, 'transitionContext');
    if (b.reenter !== undefined) out.reenter = b.reenter;
    if (b.description !== undefined) out.description = b.description;
    return out;
  });
}
function transformInvoke(inv, blood, path) {
  if (Array.isArray(inv)) return inv.map(x => transformInvoke(x, blood, path));
  if (!isObj(inv)) return inv;
  const out = {};
  for (const key of ['id', 'src']) if (inv[key] !== undefined) out[key] = clone(inv[key]);
  if (inv.input !== undefined) out.input = wrapExpr(inv.input, 'input');
  if (inv.onDone !== undefined) out.onDone = transformTransitions(inv.onDone, blood, path);
  if (inv.onError !== undefined) out.onError = transformTransitions(inv.onError, blood, path);
  if (inv.onTimeout !== undefined) out.onTimeout = transformTransitions(inv.onTimeout, blood, path);
  if (inv.onSnapshot !== undefined) out.onSnapshot = transformTransitions(inv.onSnapshot, blood, path);
  if (inv.onRejection !== undefined) out.onRejection = transformTransitions(inv.onRejection, blood, path);
  if (inv.timeout !== undefined) out.timeout = transformTimeout(inv.timeout);
  return out;
}
function nodeId(node, path, rootCfg) {
  if (node.id) return node.id;
  const parts = [];
  if (rootCfg.id) parts.push(rootCfg.id);
  parts.push(...path);
  return parts.join('.');
}
function transformNode(node, blood, path) {
  if (!isObj(node)) return node;
  const out = {};
  for (const key of ['id', 'key', 'type', 'initial', 'history', 'target', 'tags', 'meta', 'description', 'input']) {
    if (node[key] !== undefined) out[key] = clone(node[key]);
  }
  if (node.context !== undefined && path.length === 0) out.context = clone(node.context);
  if (node.states !== undefined) {
    out.states = {};
    for (const [k, v] of Object.entries(node.states)) out.states[k] = transformNode(v, blood, [...path, k]);
  }
  const on = {};
  if (isObj(node.on)) {
    for (const [ev, val] of Object.entries(node.on)) on[ev] = transformTransitions(val, blood, [...path, ev]);
  }
  if (node.onDone !== undefined) {
    const sid = nodeId(node, path, blood.rootCfg);
    let arr = transformTransitions(node.onDone, blood, [...path, 'onDone']);
    if (!Array.isArray(arr)) arr = [arr];
    on['xstate.done.state'] = arr.map(tr => ({ ...tr, matches: { stateId: sid, ...(tr.matches || {}) } }));
  }
  if (Object.keys(on).length) out.on = on;
  if (node.onError !== undefined) out.onError = transformTransitions(node.onError, blood, [...path, 'onError']);
  if (node.always !== undefined) out.always = transformTransitions(node.always, blood, [...path, 'always']);
  if (isObj(node.after)) {
    out.after = {};
    for (const [k, v] of Object.entries(node.after)) out.after[k] = transformTransitions(v, blood, [...path, 'after', k]);
  }
  if (node.timeout !== undefined) out.timeout = transformTimeout(node.timeout);
  if (node.onTimeout !== undefined) out.onTimeout = transformTransitions(node.onTimeout, blood, [...path, 'onTimeout']);
  if (node.choice !== undefined) out.choice = transformChoice(node.choice, blood, [...path, 'choice']);
  if (node.invoke !== undefined) out.invoke = transformInvoke(node.invoke, blood, [...path, 'invoke']);
  if (node.route !== undefined) out.route = transformRoute(node.route);
  if (node.entry !== undefined) out.entry = wrapActions(node.entry);
  if (node.exit !== undefined) out.exit = wrapActions(node.exit);
  if (node.output !== undefined) out.output = wrapOutput(node.output, path.join('.'), path.length === 0);
  return out;
}
function transformRoot(cfg, blood) {
  const out = {};
  const node = transformNode(cfg, blood, []);
  Object.assign(out, node);
  out['@exprLang'] = 'blood';
  if (isObj(cfg.guards)) {
    out.guards = {};
    for (const [k, v] of Object.entries(cfg.guards)) {
      out.guards[k] = { when: wrapGuard(v) };
    }
  }
  if (isObj(cfg.delays)) out.delays = transformDelays(cfg.delays);
  return out;
}

function evalAction(action, scope, blood) {
  const env = blood.env;
  const enq = scope.enq;
  if (typeof action === 'string') {
    if (enq) enq(() => env.trace.push(action));
    return undefined;
  }
  if (!isObj(action)) return undefined;
  const ty = typeof action.type === 'string' ? action.type : '';
  if (ty === 'exec') {
    const name = action.name || '';
    if (enq) enq(() => env.trace.push(name));
    return undefined;
  }
  if (ty === 'assign') {
    const v = evalExpr(action.value, scope, null, scope.params);
    const path = typeof action.path === 'string' ? action.path : '';
    const p = path === 'context' ? '' : path.startsWith('context.') ? path.slice(8) : path;
    if (p === '') return { context: clone(v) };
    return { context: setPath(scope.context ?? {}, p, v) };
  }
  if (ty === 'assignMerge' || ty === '@xstate.assign') {
    const raw = ty === '@xstate.assign' ? (action.context !== undefined ? action.context : { literal: {} }) : action.value;
    const v = evalExpr(raw, scope, null, scope.params);
    return { context: mergeContext(scope.context ?? {}, v) };
  }
  const eventFrom = (ev) => {
    if (typeof ev === 'string') return { type: ev };
    if (isObj(ev)) {
      const out = { type: typeof ev.type === 'string' ? ev.type : '' };
      for (const [k, v] of Object.entries(ev)) if (k !== 'type') out[k] = clone(v);
      return out;
    }
    return { type: '' };
  };
  const eventExpr = (kind, dataExpr) => {
    const d = evalExpr(dataExpr, scope, null, scope.params);
    const out = { type: kind };
    if (isObj(d)) for (const [k, v] of Object.entries(d)) if (k !== 'type') out[k] = clone(v);
    return out;
  };
  if (ty === 'raise' || ty === '@xstate.raise') {
    const ev = action.event !== undefined ? eventFrom(action.event) : eventExpr(action.kind || '', action.data);
    let delay = null, id = action.id || undefined;
    if (ty === '@xstate.raise' && action.delay !== undefined) delay = parseDelayMs(action.delay);
    if (delay !== null && delay !== undefined) enq.raise(ev, id ? { delay, id } : { delay });
    else enq.raise(ev);
    return undefined;
  }
  if (ty === 'sendTo') {
    let ev;
    if (action.event !== undefined) ev = eventFrom(action.event);
    else ev = eventExpr(action.kind || '', action.data);
    const target = action.target || '';
    let ref = null;
    if (target === 'parent') ref = scope.self && scope.self._parent ? scope.self._parent : null;
    else if (target === 'self') ref = scope.self || null;
    else if (scope.children && scope.children[target]) ref = scope.children[target];
    else if (scope.self && typeof scope.self.getSnapshot === 'function') {
      const ch = scope.self.getSnapshot()?.children;
      if (ch && ch[target]) ref = ch[target];
    }
    if (target === 'parent' || target === 'self') {
      if (ref) enq.sendTo(ref, ev);
    } else {
      enq.sendTo(ref || target, ev);
    }
    return undefined;
  }
  if (ty === 'spawn' || ty === '@xstate.spawn') {
    const src = action.src || '';
    const input = action.input !== undefined ? evalExpr(action.input, scope, null, scope.params) : undefined;
    const opts = {};
    if (action.id) opts.id = action.id;
    if (input !== undefined && input !== null) opts.input = input;
    enq.spawn(src, opts);
    return undefined;
  }
  if (ty === 'stop' || ty === '@xstate.stop') {
    const id = action.id || '';
    let ref = null;
    if (scope.children && scope.children[id]) ref = scope.children[id];
    if (!ref && scope.self && typeof scope.self.getSnapshot === 'function') {
      const ch = scope.self.getSnapshot()?.children;
      if (ch && ch[id]) ref = ch[id];
    }
    if (ref) enq.stop(ref);
    return undefined;
  }
  if (ty === 'cancel' || ty === '@xstate.cancel') {
    if (action.id) enq.cancel(action.id);
    return undefined;
  }
  if (ty === 'timerStart') {
    const ev = eventFrom(action.event !== undefined ? action.event : '');
    const delay = parseDelayMs(action.delay);
    if (delay !== null && action.delay !== undefined) {
      const opts = { delay };
      if (action.id) opts.id = action.id;
      enq.raise(ev, opts);
    } else enq.raise(ev);
    return undefined;
  }
  if (ty === 'emit' || ty === '@xstate.emit' || ty === 'log' || ty === '@xstate.log') return undefined;
  const name = ty || '';
  if (enq) enq(() => env.trace.push(name));
  return undefined;
}
function evaluateCode(source, slot, scope, blood) {
  const payload = JSON.parse(source);
  const env = blood.env;
  const ctx = scope.context ?? {};
  const params = scope.params ?? null;
  if (payload.$guard !== undefined) {
    return evalGuardObj(parseGuard(payload.$guard), scope, blood, slot === 'choice' || slot === 'guard' ? params : null);
  }
  if (payload.$expr !== undefined) {
    if (payload.$expr && isObj(payload.$expr) && payload.$expr.$duration !== undefined) {
      const raw = payload.$expr.$duration;
      const v = evalExpr(raw, scope, null, params);
      if (typeof v === 'number') return v;
      if (typeof v === 'string') return resolveDelayString(v, scope, blood);
      return 0;
    }
    const val = evalExpr(payload.$expr, scope, scope._output ?? null, params);
    if (slot === 'delay') {
      if (typeof val === 'number') return val;
      if (typeof val === 'string') return resolveDelayString(val, scope, blood);
      return 0;
    }
    if (slot === 'transitionContext' || slot === 'context') return val;
    return val;
  }
  if (payload.$action !== undefined) return evalAction(payload.$action, scope, blood);
  if (payload.$route !== undefined) {
    const route = payload.$route;
    const guard = route.guard !== undefined ? route.guard : (route.when !== undefined ? route.when : null);
    if (guard !== null && !evalGuardObj(parseGuard(guard), scope, blood, params)) return undefined;
    const result = {};
    if (route.context !== undefined) {
      const patch = evalExpr(route.context, scope, null, params);
      if (isObj(patch)) result.context = patch;
    }
    if (route.reenter !== undefined) result.reenter = route.reenter;
    if (route.description !== undefined) result.description = route.description;
    return result;
  }
  if (payload.$output !== undefined) {
    const info = payload.$output;
    const o = evalOutputExpr(info, scope, blood);
    return o;
  }
  return undefined;
}
function resolveNamedDelayRaw(name, scope, blood) {
  const delays = blood.delaysRaw;
  if (!isObj(delays) || !Object.prototype.hasOwnProperty.call(delays, name)) return null;
  const raw = delays[name];
  if (typeof raw === 'number') return raw;
  if (typeof raw === 'string') { const p = parseDelayMs(raw); return p; }
  if (isObj(raw)) {
    if (Object.prototype.hasOwnProperty.call(raw, 'duration')) return resolveDelayRawValue(raw.duration, scope, blood);
    if (isExprJson(raw)) return resolveDelayRawValue(raw, scope, blood);
  }
  return null;
}
function resolveDelayRawValue(raw, scope, blood) {
  if (typeof raw === 'number') return raw;
  if (typeof raw === 'string') return resolveDelayString(raw, scope, blood);
  if (isObj(raw)) {
    const v = evalExpr(raw, scope, null, scope.params ?? null);
    if (typeof v === 'number') return v;
    if (typeof v === 'string') return resolveDelayString(v, scope, blood);
  }
  return 0;
}
function resolveDelayString(v, scope, blood) {
  const p = parseDelayMs(v);
  if (p !== null) return p;
  const named = resolveNamedDelayRaw(v, scope, blood);
  if (named !== null) return named;
  return 0;
}
function evalOutputExpr(info, scope, blood) {
  const env = blood.env;
  let outputArg = null;
  if (info.root) {
    if (blood.rootCfg.type === 'parallel') {
      const agg = {};
      const stored = env.outputsByActor.get(scope.self);
      if (stored) {
        for (const [statePath, val] of stored.entries()) {
          const region = statePath.split('.')[0];
          if (region) agg[region] = clone(val);
        }
      }
      outputArg = agg;
    } else {
      outputArg = env.lastOutputs.get(scope.self);
      if (outputArg === undefined) outputArg = null;
    }
  }
  const val = evalExpr(info.expr, scope, outputArg, scope.params ?? null);
  if (!info.root) {
    if (!env.outputsByActor.has(scope.self)) env.outputsByActor.set(scope.self, new Map());
    env.outputsByActor.get(scope.self).set(info.statePath, clone(val));
    env.lastOutputs.set(scope.self, clone(val));
  }
  return val;
}

function parseTests() {
  const cases = [];
  for (const chunk of chunks) {
    const q = chunk.indexOf('"');
    if (q < 0) continue;
    const name = chunk.slice(0, q);
    if (!name.startsWith('conformance: ')) continue;
    const body = chunk;
    const machineByVar = {};
    const machineRe = /(?:let\s+(\w+)\s*:\s*xstate\.Machine\s*=\s*)?xstate\.machineFromJSON\("""\n([\s\S]*?)\n"""\)\?/g;
    let mm;
    while ((mm = machineRe.exec(body))) {
      let varname = mm[1];
      if (!varname) {
        const before = body.slice(Math.max(0, mm.index - 120), mm.index);
        const lm = /let\s+(\w+)\s*:\s*xstate\.Machine\s*=\s*$/.exec(before);
        varname = lm ? lm[1] : 'm';
      }
      try { machineByVar[varname] = JSON.parse(mm[2]); }
      catch (e) { throw new Error(`JSON parse in ${name}: ${e.message}`); }
    }
    const regs = {};
    const regRe = /sys\.register\("([^"]+)",\s*move\s+(\w+)\)/g;
    let rm;
    while ((rm = regRe.exec(body))) if (machineByVar[rm[2]] !== undefined) regs[rm[1]] = machineByVar[rm[2]];
    if (!regs.main) {
      const firstVar = Object.keys(machineByVar)[0];
      if (firstVar) regs.main = machineByVar[firstVar];
    }
    const timeline = [];
    const cmdRe = /sys\.send\(root,\s*xstate\.Event\.new\("([^"]+)"\)\)|sys\.send\(root,\s*xstate\.Event\.with_data\("([^"]+)",\s*std\.json\.Value\.parse\("""\n([\s\S]*?)\n"""\)\?\)\)|sys\.advance\((\d+)\)/g;
    let cm;
    while ((cm = cmdRe.exec(body))) {
      if (cm[1] !== undefined) timeline.push({ kind: 'send', event: { type: cm[1] } });
      else if (cm[2] !== undefined) {
        const data = JSON.parse(cm[3]);
        const ev = { type: cm[2] };
        if (isObj(data)) for (const [k, v] of Object.entries(data)) if (k !== 'type') ev[k] = v;
        timeline.push({ kind: 'send', event: ev });
      } else if (cm[4] !== undefined) timeline.push({ kind: 'advance', ms: Number(cm[4]) });
    }
    const exp = {};
    let m;
    if ((m = /xstate\.json_equal\(sys\.value\(root\),\s*std\.json\.Value\.parse\("""\n([\s\S]*?)\n"""\)\?\)/.exec(body))) exp.value = JSON.parse(m[1]);
    if ((m = /xstate\.json_equal\(sys\.state\(root\)\.context,\s*std\.json\.Value\.parse\("""\n([\s\S]*?)\n"""\)\?\)/.exec(body))) exp.context = JSON.parse(m[1]);
    if ((m = /sys\.status\(root\)\s+is\s+\.(Active|Done|Stopped|Error)/.exec(body))) exp.status = m[1];
    if ((m = /xstate\.json_equal\(sys\.output\(root\),\s*std\.json\.Value\.parse\("""\n([\s\S]*?)\n"""\)\?\)/.exec(body))) exp.output = JSON.parse(m[1]);
    if ((m = /sys\.executed_names\(\)\s*==\s*\[([\s\S]*?)\]/.exec(body))) {
      try { exp.executed = JSON.parse('[' + m[1] + ']'); } catch {}
    }
    cases.push({ name, regs, timeline, exp });
  }
  return cases;
}

function deepEqual(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return a === b;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return a === b;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!deepEqual(a[i], b[i])) return false;
    return true;
  }
  const ak = Object.keys(a), bk = Object.keys(b);
  if (ak.length !== bk.length) return false;
  for (const k of ak) {
    if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
    if (!deepEqual(a[k], b[k])) return false;
  }
  return true;
}
function runCase(c) {
  const env = {
    trace: [],
    actorSources: {},
    outputsByActor: new WeakMap(),
    lastOutputs: new WeakMap(),
  };
  const machines = {};
  const makeMachine = (cfg, mname) => {
    const blood = {
      cfg, rootCfg: cfg, env, mname,
      guardsRaw: isObj(cfg.guards) ? cfg.guards : {},
      delaysRaw: isObj(cfg.delays) ? cfg.delays : {},
    };
    const evaluator = ({ source, slot, scope }) => evaluateCode(source, slot, scope, blood);
    const jcfg = transformRoot(cfg, blood);
    const sources = { evaluators: { blood: evaluator }, actors: env.actorSources };
    const machine = machineFromJSON(jcfg, sources);
    if (isObj(cfg.options)) machine.options = clone(cfg.options);
    return machine;
  };
  const names = Object.keys(c.regs);
  const children = names.filter(n => n !== 'main');
  for (const n of children) {
    machines[n] = makeMachine(c.regs[n], n);
    env.actorSources[n] = machines[n];
  }
  machines.main = makeMachine(c.regs.main, 'main');
  env.actorSources.main = machines.main;
  const clock = new SimulatedClock();
  const system = createSystem();
  const rootActor = system.createActor(machines.main, { clock });
  rootActor.subscribe({ error() {} });
  rootActor.start();
  for (const step of c.timeline) {
    if (step.kind === 'send') rootActor.send(step.event);
    else if (step.kind === 'advance') clock.increment(step.ms);
  }
  const snap = rootActor.getSnapshot();
  const statusMap = { active: 'Active', done: 'Done', error: 'Error', stopped: 'Stopped' };
  return {
    value: snap.value,
    context: snap.context,
    status: statusMap[snap.status] || snap.status,
    output: snap.output === undefined ? null : snap.output,
    hasOutput: snap.output !== undefined,
    executed: env.trace,
  };
}

const cases = parseTests();
const results = [];
let pass = 0, fail = 0;
for (const c of cases) {
  if (process.argv.includes('--progress')) console.error('CASE', c.name);
  let got;
  try {
    got = runCase(c);
  } catch (e) {
    fail++;
    results.push({ name: c.name, error: e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : String(e) });
    if (results.length <= maxShow) console.log('ERROR', c.name, '=>', e.message);
    continue;
  }
  const diffs = [];
  if (c.exp.value !== undefined && !deepEqual(got.value, c.exp.value)) diffs.push(`value got=${JSON.stringify(got.value)} exp=${JSON.stringify(c.exp.value)}`);
  if (c.exp.context !== undefined && !deepEqual(got.context, c.exp.context)) diffs.push(`context got=${JSON.stringify(got.context)} exp=${JSON.stringify(c.exp.context)}`);
  if (c.exp.status !== undefined && got.status !== c.exp.status) diffs.push(`status got=${got.status} exp=${c.exp.status}`);
  if (c.exp.output !== undefined && (!got.hasOutput || !deepEqual(got.output, c.exp.output))) diffs.push(`output got=${JSON.stringify(got.output)} exp=${JSON.stringify(c.exp.output)}`);
  if (c.exp.executed !== undefined && !deepEqual(got.executed, c.exp.executed)) diffs.push(`executed got=${JSON.stringify(got.executed)} exp=${JSON.stringify(c.exp.executed)}`);
  if (diffs.length) {
    fail++;
    results.push({ name: c.name, diffs, got });
    if (fail <= maxShow) console.log('MISMATCH', c.name, '\n  ' + diffs.join('\n  '));
    if (verbose) console.log('  case', JSON.stringify(c.timeline), JSON.stringify(Object.keys(c.regs)));
  } else pass++;
}
console.log(`\nLIVE XSTATE RESULT: total=${cases.length} pass=${pass} fail=${fail}`);
if (fail) {
  console.log('Failed cases:');
  for (const r of results) console.log(' -', r.name, r.error ? `ERROR ${r.error}` : r.diffs.map(d => d.split(' got=')[0]).join(', '));
  process.exitCode = 1;
}
