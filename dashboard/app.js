'use strict';

/* Codex AI Company - GitHub Pages static shell.
 * The live API is a local-only service. The base URL is injected by ../config.js.
 */
const API_BASE = (() => {
  const value = typeof window !== 'undefined' && typeof window.COMPANY_API === 'string'
    ? window.COMPANY_API.trim()
    : '';
  return value.replace(/\/+$/, '');
})();
const apiUrl = (path) => (API_BASE && path.startsWith('/') ? `${API_BASE}${path}` : path);


/* Codex AI Company — zero-build management dashboard.
 * Contract: docs/API.md (v1, frozen).
 * No external resources. All server-provided text is inserted with textContent.
 */

const $ = (selector, root = document) => root.querySelector(selector);

const ROUTES = {
  overview: {
    kicker: 'OPERATIONS',
    title: '公司总览',
    subtitle: '全员运行态势与关键指标'
  },
  tasks: {
    kicker: 'TASK ORCHESTRATION',
    title: '任务中心',
    subtitle: '递归任务树 · 依赖关系 · 执行事件'
  },
  agents: {
    kicker: 'WORKFORCE',
    title: '员工',
    subtitle: '在线状态、能力画像与当前负载'
  },
  departments: {
    kicker: 'PERFORMANCE',
    title: '部门绩效',
    subtitle: '仅展示 overview.departments 提供的真实指标'
  },
  messages: {
    kicker: 'INBOX & APPROVALS',
    title: '消息与审批',
    subtitle: '跨员工消息流与人工决策队列'
  },
  meetings: {
    kicker: 'MEETING ROOM',
    title: '会议',
    subtitle: '多轮发言、引用与会议结论'
  },
  experts: {
    kicker: 'WEB EXPERTS',
    title: '外部专家',
    subtitle: 'ChatGPT / Claude / Gemini / Grok 网页会话接入状态与真实对话历史'
  }
};

const TASK_STATUS = {
  pending: '待处理',
  assigned: '已分派',
  running: '执行中',
  waiting: '等待中',
  reviewing: '审核中',
  blocked: '受阻',
  completed: '已完成',
  failed: '失败',
  cancelled: '已取消'
};

const AGENT_STATUS = {
  idle: '空闲',
  working: '工作中',
  waiting: '等待',
  blocked: '受阻',
  offline: '离线'
};

const APPROVAL_STATUS = {
  pending: '待审批',
  approved: '已通过',
  rejected: '已驳回'
};

const MEETING_STATUS = {
  open: '进行中',
  closed: '已结束'
};

const MESSAGE_KIND = {
  instruction: '指令',
  report: '汇报',
  handoff: '交接',
  approval: '审批',
  system: '系统'
};

const TASK_FILTERS = [
  'all', 'pending', 'assigned', 'running', 'waiting', 'reviewing',
  'blocked', 'completed', 'failed', 'cancelled'
];

const state = {
  overview: null,
  health: null,
  agents: [],
  departments: [],
  tree: [],
  events: [],
  messages: [],
  meetings: [],
  approvals: [],
  selectedTaskId: null,
  selectedMeetingId: null,
  expertStatus: null,
  expertConversations: [],
  selectedConversationId: null,
  expertError: '',
  taskFilter: 'all',
  collapsed: new Set(),
  knownEventIds: new Set(),
  routeSeq: 0,
  stream: null,
  reconnectTimer: null,
  reconnectAttempt: 0,
  stopped: false
};

const els = {
  view: null,
  pageTitle: null,
  pageKicker: null,
  pageSubtitle: null,
  connection: null,
  connectionText: null,
  pauseBadge: null,
  serviceMeta: null,
  stopBtn: null,
  resumeBtn: null,
  drawer: null,
  drawerTitle: null,
  drawerBody: null,
  drawerClose: null,
  toastStack: null
};

/* ---------- DOM helpers (never innerHTML) ---------- */

function appendChildren(node, children) {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    if (Array.isArray(child)) {
      appendChildren(node, child);
    } else if (child instanceof Node) {
      node.appendChild(child);
    } else {
      node.appendChild(document.createTextNode(String(child)));
    }
  }
}

function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') {
      node.className = String(value);
    } else if (key === 'text') {
      node.textContent = String(value);
    } else if (key === 'dataset') {
      Object.assign(node.dataset, value);
    } else if (key === 'style') {
      Object.assign(node.style, value);
    } else if (key.startsWith('on') && typeof value === 'function') {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else {
      node.setAttribute(key, value === true ? '' : String(value));
    }
  }
  appendChildren(node, children);
  return node;
}

function clear(node) {
  node.replaceChildren();
}

function isEmpty(value) {
  return value === null || value === undefined || value === '';
}

function display(value, fallback = '—') {
  return isEmpty(value) ? fallback : String(value);
}

function displayNumber(value) {
  return typeof value === 'number' && Number.isFinite(value)
    ? new Intl.NumberFormat('zh-CN').format(value)
    : '—';
}

function displayMinutes(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  return `${new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 }).format(value)} 分钟`;
}

function shortId(value) {
  if (typeof value !== 'string' || value.length === 0) return '—';
  return value.slice(0, 8);
}

function safeClass(value) {
  return typeof value === 'string' && /^[a-z][a-z-]{0,23}$/.test(value) ? value : '';
}

function safeColor(value, fallback = '#343c56') {
  return typeof value === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(value) ? value : fallback;
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function statusLabel(status, map) {
  if (isEmpty(status)) return '未知';
  return Object.prototype.hasOwnProperty.call(map, status) ? map[status] : String(status);
}

function badge(status, map, extraClass = '') {
  const cls = safeClass(status);
  return h(
    'span',
    { class: ['badge', cls, extraClass].filter(Boolean).join(' ') },
    statusLabel(status, map)
  );
}

function tag(text, extraClass = '') {
  return h('span', { class: ['tag', extraClass].filter(Boolean).join(' ') }, display(text));
}

function timeValue(value) {
  if (isEmpty(value)) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatTime(value, full = false) {
  const date = timeValue(value);
  if (!date) return '—';
  const options = full
    ? { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }
    : { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false };
  return new Intl.DateTimeFormat('zh-CN', options).format(date);
}

function formatFullTime(value) {
  const date = timeValue(value);
  if (!date) return '—';
  return date.toISOString();
}

function emptyNote(text) {
  return h('div', { class: 'empty-note' }, text);
}

function panel(title, subtitle, body, options = {}) {
  return h(
    'section',
    { class: `panel${options.className ? ` ${options.className}` : ''}` },
    h(
      'header',
      { class: 'panel-head' },
      h(
        'div',
        {},
        h('h2', { class: 'section-title' }, title),
        subtitle ? h('p', { class: 'section-sub' }, subtitle) : null
      ),
      options.aside || null
    ),
    body
  );
}

function toast(message, kind = '') {
  const node = h('div', { class: `toast${kind ? ` ${kind}` : ''}`, role: 'status' }, message);
  els.toastStack.appendChild(node);
  window.setTimeout(() => node.remove(), 4600);
}

/* ---------- API ---------- */

async function apiGet(path) {
  const response = await fetch(apiUrl(path), {
    method: 'GET',
    headers: { Accept: 'application/json' },
    cache: 'no-store'
  });
  if (!response.ok) {
    throw new Error(`GET ${path} → HTTP ${response.status}`);
  }
  return response.json();
}

async function apiSend(path, method, payload) {
  const response = await fetch(apiUrl(path), {
    method,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(payload || {})
  });
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (!response.ok) {
    const detail = data && typeof data.error === 'string' ? `：${data.error}` : '';
    throw new Error(`${method} ${path} → HTTP ${response.status}${detail}`);
  }
  return data;
}

function encodeId(value) {
  return encodeURIComponent(String(value));
}

/* ---------- Header / connection ---------- */

function setConnection(status) {
  if (!els.connection) return;
  els.connection.classList.remove('is-online', 'is-offline', 'is-connecting');
  if (status === 'online') {
    els.connection.classList.add('is-online');
    els.connectionText.textContent = 'SSE 在线';
  } else if (status === 'offline') {
    els.connection.classList.add('is-offline');
    els.connectionText.textContent = 'SSE 离线';
  } else {
    els.connection.classList.add('is-connecting');
    els.connectionText.textContent = '连接中';
  }
}

function updatePaused(paused) {
  const isPaused = paused === true;
  state.stopped = isPaused;
  if (els.pauseBadge) els.pauseBadge.hidden = !isPaused;
  if (els.stopBtn) els.stopBtn.disabled = isPaused;
  if (els.resumeBtn) els.resumeBtn.disabled = !isPaused;
}

function updateServiceMeta() {
  if (!els.serviceMeta) return;
  if (state.health && state.health.ok === true) {
    const version = display(state.health.version, '');
    els.serviceMeta.textContent = version ? `服务在线 · v${version}` : '服务在线';
  } else {
    els.serviceMeta.textContent = '服务连接中';
  }
}

/* ---------- Overview ---------- */

function statCard(label, value, foot, tone, iconPath) {
  return h(
    'article',
    { class: 'stat-card', dataset: { tone } },
    h(
      'div',
      { class: 'stat-top' },
      h('span', {}, label),
      h('span', { class: 'stat-icon', 'aria-hidden': 'true' },
        h('svg', { viewBox: '0 0 20 20' }, h('path', { d: iconPath })))
    ),
    h('strong', { class: 'stat-value' }, displayNumber(value)),
    h('span', { class: 'stat-foot' }, foot)
  );
}

function renderOverview() {
  const seq = ++state.routeSeq;
  const overview = state.overview;
  const counts = overview && overview.counts && typeof overview.counts === 'object' ? overview.counts : null;

  const cards = h(
    'div',
    { class: 'stat-grid' },
    statCard('今日任务', counts ? (Number.isFinite(counts.tasksToday) ? counts.tasksToday : counts.tasks) : null, Number.isFinite(counts && counts.tasksToday) ? 'overview.counts.tasksToday' : 'overview.counts.tasks', 'total', 'M3 4h14v12H3zM6 2v4M14 2v4M6 9h3M11 9h3M6 12h3'),
    statCard('执行中', counts ? counts.running : null, 'overview.counts.running', 'run', 'M10 3a7 7 0 1 0 7 7M10 3v4l3 2'),
    statCard('已完成', counts ? counts.completed : null, 'overview.counts.completed', 'done', 'M4 10.5l3.5 3.5L16 5.5'),
    statCard('失败', counts ? counts.failed : null, 'overview.counts.failed', 'fail', 'M6 6l8 8M14 6l-8 8'),
    statCard('待审批', counts ? counts.waitingApproval : null, 'overview.counts.waitingApproval', 'approve', 'M6 3h8v14l-4-2.5L6 17zM8 7h4'),
    statCard('在线员工', counts ? counts.agentsOnline : null, 'overview.counts.agentsOnline', 'agents', 'M10 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM4 17c.7-3 3-4.7 6-4.7s5.3 1.7 6 4.7')
  );

  const departments = overview && Array.isArray(overview.departments) ? overview.departments : [];
  const maxTasks = departments.reduce((max, item) => {
    const value = item && typeof item.tasks === 'number' && Number.isFinite(item.tasks) ? item.tasks : 0;
    return Math.max(max, value);
  }, 0);

  const bars = departments.length
    ? h(
      'div',
      { class: 'dept-bars', role: 'list', 'aria-label': '部门工作量' },
      departments.map((department, index) => {
        const tasks = department && typeof department.tasks === 'number' ? department.tasks : null;
        const width = tasks !== null && maxTasks > 0 ? Math.max(0, Math.min(100, (tasks / maxTasks) * 100)) : 0;
        const working = department && typeof department.working === 'number' ? department.working : null;
        const agents = department && typeof department.agents === 'number' ? department.agents : null;
        return h(
          'div',
          { class: 'dept-bar', role: 'listitem' },
          h(
            'div',
            { class: 'dept-bar-head' },
            h('span', { class: 'dept-bar-name' }, display(department && department.name, '未命名部门')),
            h('span', { class: 'dept-bar-meta' }, tasks === null ? '任务数 —' : `${displayNumber(tasks)} 个任务`)
          ),
          h(
            'div',
            {
              class: 'dept-bar-track',
              role: 'img',
              'aria-label': `${display(department && department.name, '未命名部门')}：${tasks === null ? '任务数未知' : `${tasks} 个任务`}`
            },
            h('div', { class: `dept-bar-fill tone-${index % 5}`, style: { width: `${width}%` } })
          ),
          h(
            'div',
            { class: 'dept-bar-sub' },
            `员工 ${displayNumber(agents)} · 工作中 ${displayNumber(working)}`
          )
        );
      })
    )
    : emptyNote('暂无部门工作量数据');

  const events = asArray(overview && overview.recentEvents);
  const timeline = events.length
    ? h('div', { class: 'timeline', role: 'list', 'aria-label': '最近任务活动' },
      events.map((event) => eventItem(event)))
    : emptyNote('暂无活动事件');

  const generated = overview ? formatFullTime(overview.generatedAt) : '—';
  const root = h(
    'div',
    { class: 'section-stack' },
    h('p', { class: 'page-intro' },
      '公司运行快照来自 ', h('strong', {}, '/api/company/overview'),
      ' 与 SSE 实时推送。统计值为空时显示 “—”，不推算未知进度。'),
    cards,
    h(
      'div',
      { class: 'overview-grid' },
      panel('部门工作量', '条形长度按各部门 tasks 相对最大值计算', h('div', { class: 'panel-body' }, bars)),
      panel(
        '最近任务活动',
        '最新事件排在最前',
        h('div', { class: 'panel-body' }, timeline),
        { aside: h('span', { class: 'toolbar-note', title: generated }, `快照 ${formatTime(overview && overview.generatedAt)}`) }
      )
    )
  );

  if (seq === state.routeSeq) {
    clear(els.view);
    els.view.appendChild(root);
  }
}

function eventItem(event, compact = false) {
  const type = display(event && event.type, 'unknown');
  const summary = display(event && event.summary, '无事件摘要');
  if (compact) {
    return h(
      'div',
      { class: 'mini-event' },
      h('span', { class: 'mini-time' }, formatTime(event && event.ts)),
      h('span', { class: 'mini-copy' }, summary, h('span', {}, type))
    );
  }
  return h(
    'div',
    { class: 'timeline-item', dataset: { type }, role: 'listitem' },
    h('div', { class: 'timeline-rail' }, h('span', { class: 'timeline-dot' })),
    h(
      'div',
      { class: 'timeline-body' },
      h('div', { class: 'timeline-summary' }, summary),
      h(
        'div',
        { class: 'timeline-meta' },
        h('span', { class: 'timeline-type' }, type),
        h('span', {}, formatTime(event && event.ts)),
        event && event.agentId ? h('span', {}, `员工 ${shortId(event.agentId)}`) : null,
        event && event.source ? h('span', {}, `来源 ${display(event.source)}`) : null
      )
    )
  );
}

/* ---------- Tasks ---------- */

function flattenTree(nodes, output = []) {
  for (const node of asArray(nodes)) {
    if (!node || typeof node !== 'object') continue;
    output.push(node);
    flattenTree(node.children, output);
  }
  return output;
}

function findTask(id) {
  return flattenTree(state.tree).find((node) => node && node.id === id) || null;
}

function agentName(id) {
  const agent = state.agents.find((item) => item && item.id === id);
  return agent && !isEmpty(agent.name) ? agent.name : emptyFallback(id, '未分派');
}

function departmentName(id) {
  const department = state.departments.find((item) => item && item.id === id);
  return department && !isEmpty(department.name) ? department.name : emptyFallback(id, '未指定部门');
}

function emptyFallback(value, fallback) {
  return isEmpty(value) ? fallback : String(value);
}

function taskMatches(task) {
  return state.taskFilter === 'all' || (task && task.status === state.taskFilter);
}

function collectVisibleTaskIds(nodes, visible) {
  let hasMatch = false;
  for (const node of asArray(nodes)) {
    if (!node || typeof node !== 'object') continue;
    const childHasMatch = collectVisibleTaskIds(node.children, visible);
    if (taskMatches(node) || childHasMatch) {
      visible.add(node.id);
      hasMatch = true;
    }
  }
  return hasMatch;
}


function renderTasks() {
  const seq = ++state.routeSeq;
  const allTasks = flattenTree(state.tree);
  const matching = allTasks.filter(taskMatches);

  const filterButtons = h(
    'div',
    { class: 'filter-group', role: 'group', 'aria-label': '按状态筛选任务' },
    h('span', { class: 'filter-label' }, '状态'),
    TASK_FILTERS.map((status) => {
      const count = status === 'all'
        ? allTasks.length
        : allTasks.filter((task) => task && task.status === status).length;
      return h(
        'button',
        {
          type: 'button',
          class: `chip${state.taskFilter === status ? ' active' : ''}`,
          'aria-pressed': state.taskFilter === status ? 'true' : 'false',
          onclick: () => {
            state.taskFilter = status;
            renderTasks();
          }
        },
        `${status === 'all' ? '全部' : statusLabel(status, TASK_STATUS)} ${count}`
      );
    })
  );

  const filterSet = new Set();
  if (state.taskFilter === 'all') {
    for (const task of allTasks) if (task && task.id) filterSet.add(task.id);
  } else {
    collectVisibleTaskIds(state.tree, filterSet);
  }
  const treeBody = matching.length
    ? renderTreeNodes(state.tree, filterSet)
    : h('div', { class: 'panel-body' }, emptyNote('当前筛选条件下没有任务'));

  const breakdown = h(
    'div',
    { class: 'dep-list' },
    TASK_FILTERS.slice(1).map((status) => {
      const count = allTasks.filter((task) => task && task.status === status).length;
      return h(
        'div',
        { class: 'dep-row' },
        badge(status, TASK_STATUS),
        h('span', { class: 'dep-id' }, displayNumber(count))
      );
    })
  );

  const root = h(
    'div',
    { class: 'section-stack' },
    h(
      'div',
      { class: 'toolbar' },
      filterButtons,
      h('span', { class: 'toolbar-note' }, `当前显示 ${matching.length} / ${allTasks.length} 项`)
    ),
    h(
      'div',
      { class: 'tasks-layout' },
      panel(
        '任务树',
        '点击任务打开右侧详情抽屉，使用箭头折叠子树',
        h('div', { class: 'task-tree', role: 'tree' }, treeBody),
        { aside: h('span', { class: 'toolbar-note' }, '/tasks/tree') }
      ),
      panel(
        '任务分布',
        '按契约状态统计，共 ' + `${allTasks.length} 项`,
        h('div', { class: 'panel-body' }, breakdown),
        {
          aside: matching.length
            ? h('button', { type: 'button', class: 'btn btn-sm', onclick: () => openTask(matching[0].id) }, '打开首个任务')
            : null
        }
      )
    )
  );

  if (seq === state.routeSeq) {
    clear(els.view);
    els.view.appendChild(root);
  }
}

function renderTreeNodes(nodes, visibleIds, depth = 0) {
  const rows = [];
  for (const node of asArray(nodes)) {
    if (!node || typeof node !== 'object') continue;
    const children = asArray(node.children).filter((child) => child && visibleIds.has(child.id));
    const visible = visibleIds.has(node.id);
    if (!visible && children.length === 0) continue;

    const collapsed = state.collapsed.has(node.id);
    const row = h(
      'div',
      { class: 'tree-row', role: 'treeitem', 'aria-level': String(depth + 1), 'aria-expanded': children.length ? String(!collapsed) : undefined },
      children.length
        ? h(
          'button',
          {
            type: 'button',
            class: 'tree-caret',
            'aria-label': `${collapsed ? '展开' : '折叠'} ${display(node.title, '任务')}`,
            onclick: () => {
              if (collapsed) state.collapsed.delete(node.id);
              else state.collapsed.add(node.id);
              renderTasks();
            }
          },
          collapsed ? '▸' : '▾'
        )
        : h('span', { class: 'tree-caret leaf', 'aria-hidden': 'true' }, '·'),
      h(
        'button',
        { type: 'button', class: 'tree-main', onclick: () => openTask(node.id) },
        h('span', { class: 'tree-title' }, display(node.title, '未命名任务')),
        h(
          'span',
          { class: 'tree-meta' },
          badge(node.status, TASK_STATUS),
          h('span', {}, agentName(node.assignedAgentId)),
          node.stage ? h('span', {}, `阶段 ${display(node.stage)}`) : null
        )
      )
    );

    if (node.id === state.selectedTaskId) row.classList.add('selected');

    rows.push(
      h('div', { class: 'tree-node', role: 'none' }, row,
        children.length && !collapsed
          ? h('div', { class: 'tree-children', role: 'group' }, renderTreeNodes(node.children, visibleIds, depth + 1))
          : null)
    );
  }
  return rows;
}

function openTask(id) {
  const task = findTask(id);
  if (!task) return;
  state.selectedTaskId = id;
  renderTasks();
  openDrawer(`任务详情 · ${display(task.title, '未命名任务')}`, renderTaskDetail(task));
}

function detailSection(label, content) {
  return h('section', { class: 'detail-section' }, h('span', { class: 'detail-label' }, label), content);
}

function kv(label, value) {
  return h('div', { class: 'detail-kv' }, h('dt', {}, label), h('dd', {}, value));
}

function fileList(files, kind) {
  const list = asArray(files);
  if (list.length === 0) return h('p', { class: 'detail-text metric-unknown' }, '—');
  return h(
    'div',
    { class: 'file-list' },
    list.map((file) => h(
      'div',
      { class: 'file-row' },
      h('span', { class: 'file-kind' }, kind),
      h('span', { class: 'file-path' }, display(file))
    ))
  );
}

function renderTaskDetail(task) {
  const dependencies = asArray(task.dependsOn);
  const relatedEvents = state.events.filter((event) => event && event.taskId === task.id).slice(0, 12);
  const childCount = asArray(task.children).length;

  return h(
    'div',
    {},
    h(
      'div',
      { class: 'task-heading' },
      h('h3', {}, display(task.title, '未命名任务')),
      badge(task.status, TASK_STATUS)
    ),
    detailSection('描述', h('p', { class: 'detail-text' }, display(task.description, '—'))),
    detailSection(
      '执行信息',
      h(
        'div',
        { class: 'detail-grid' },
        kv('负责员工', agentName(task.assignedAgentId)),
        kv('所属部门', departmentName(task.departmentId)),
        kv('阶段', display(task.stage)),
        kv('优先级', display(task.priority)),
        kv('审核状态', display(task.reviewStatus)),
        kv('子任务', `${childCount} 项`),
        kv('创建时间', formatFullTime(task.createdAt)),
        kv('完成时间', formatFullTime(task.completedAt))
      )
    ),
    detailSection(
      '依赖',
      dependencies.length
        ? h('div', { class: 'dep-list' },
          dependencies.map((dependency) => {
            const id = typeof dependency === 'string' ? dependency : dependency && dependency.id;
            const kind = typeof dependency === 'object' && dependency ? dependency.kind : null;
            return h(
              'div',
              { class: 'dep-row' },
              h('span', { class: 'dep-id' }, display(id, '—')),
              h('span', { class: 'dep-kind' }, display(kind, 'blocks'))
            );
          }))
        : h('p', { class: 'detail-text metric-unknown' }, '—')
    ),
    detailSection('输入文件', fileList(task.inputFiles, 'IN')),
    detailSection('输出文件', fileList(task.outputFiles, 'OUT')),
    task.errorMessage
      ? detailSection('错误信息', h('div', { class: 'error-box' }, display(task.errorMessage)))
      : null,
    detailSection(
      '事件历史',
      relatedEvents.length
        ? h('div', { class: 'mini-timeline' }, relatedEvents.map((event) => eventItem(event, true)))
        : h('p', { class: 'detail-text metric-unknown' }, '—')
    )
  );
}

/* ---------- Agents ---------- */

function avatarNode(agent, large = false) {
  const status = safeClass(agent && agent.status);
  const initials = !isEmpty(agent && agent.name)
    ? String(agent.name).trim().slice(0, 2)
    : '?';
  return h(
    'span',
    {
      class: 'avatar',
      'aria-hidden': 'true',
      style: { background: safeColor(agent && agent.color) }
    },
    initials,
    h('span', { class: `avatar-status ${status}`.trim() })
  );
}

function renderAgents() {
  const seq = ++state.routeSeq;
  const agents = state.agents;

  const grid = agents.length
    ? h(
      'div',
      { class: 'agents-grid' },
      agents.map((agent) => h(
        'button',
        {
          type: 'button',
          class: 'agent-card',
          onclick: () => openAgent(agent)
        },
        h(
          'div',
          { class: 'agent-card-top' },
          avatarNode(agent),
          h(
            'span',
            { class: 'agent-ident' },
            h('span', { class: 'agent-name' }, display(agent.name, '未命名员工')),
            h('span', { class: 'agent-title' }, display(agent.title, '—'))
          )
        ),
        badge(agent.status, AGENT_STATUS),
        h(
          'span',
          { class: 'agent-facts' },
          h('span', { class: 'agent-fact' }, h('span', {}, '部门'), h('span', {}, departmentName(agent.departmentId))),
          h('span', { class: 'agent-fact' }, h('span', {}, '当前任务'), h('span', { title: display(agent.currentTaskId) }, agent.currentTaskId ? (findTask(agent.currentTaskId)?.title || agent.currentTaskId) : '—')),
          h('span', { class: 'agent-fact' }, h('span', {}, '平台'), h('span', { title: display(agent.platform) }, display(agent.platform))),
          h('span', { class: 'agent-fact' }, h('span', {}, '线程 ID'), h('span', {}, shortId(agent.threadId)))
        ),
        asArray(agent.capabilities).length
          ? h('span', { class: 'agent-cap-row' },
            asArray(agent.capabilities).slice(0, 4).map((capability) => tag(capability)))
          : null
      ))
    )
    : h('div', { class: 'panel-body' }, emptyNote('暂无员工数据'));

  const working = agents.filter((agent) => agent && agent.status === 'working').length;
  const online = agents.filter((agent) => agent && agent.status !== 'offline').length;

  const root = h(
    'div',
    { class: 'section-stack' },
    h('p', { class: 'page-intro' },
      `共 ${agents.length} 名员工，非离线 ${online} 名，工作中 ${working} 名。状态与任务直接来自 `,
      h('strong', {}, '/api/company/agents'), '。'
    ),
    grid
  );

  if (seq === state.routeSeq) {
    clear(els.view);
    els.view.appendChild(root);
  }
}

function openAgent(agent) {
  if (!agent) return;
  const recentEvents = state.events
    .filter((event) => event && event.agentId === agent.id)
    .slice(0, 8);
  const tasks = flattenTree(state.tree)
    .filter((task) => task && task.assignedAgentId === agent.id)
    .sort((a, b) => {
      const ta = timeValue(a.updatedAt)?.getTime() || 0;
      const tb = timeValue(b.updatedAt)?.getTime() || 0;
      return tb - ta;
    })
    .slice(0, 8);

  const body = h(
    'div',
    {},
    h(
      'div',
      { class: 'profile-head' },
      avatarNode(agent, true),
      h(
        'div',
        {},
        h('h3', { class: 'profile-name' }, display(agent.name, '未命名员工')),
        h('p', { class: 'profile-role' }, `${display(agent.title, '—')} · ${departmentName(agent.departmentId)}`)
      )
    ),
    detailSection(
      '状态与平台',
      h(
        'div',
        { class: 'detail-grid' },
        kv('状态', statusLabel(agent.status, AGENT_STATUS)),
        kv('平台', display(agent.platform)),
        kv('模型', display(agent.model)),
        kv('权限', display(agent.permission)),
        kv('线程 ID', display(agent.threadId)),
        kv('父线程 ID', display(agent.parentThreadId)),
        kv('可写权限', agent.canWrite === true ? '是' : agent.canWrite === false ? '否' : '—'),
        kv('更新时间', formatFullTime(agent.updatedAt))
      )
    ),
    detailSection(
      '能力标签',
      asArray(agent.capabilities).length
        ? h('div', { class: 'agent-cap-row' }, asArray(agent.capabilities).map((item) => tag(item)))
        : h('p', { class: 'detail-text metric-unknown' }, '—')
    ),
    detailSection(
      '历史任务',
      tasks.length
        ? h('div', { class: 'task-list' }, tasks.map((task) => h(
          'div',
          { class: 'task-list-row' },
          h('strong', {}, display(task.title, '未命名任务')),
          h('span', {}, `${statusLabel(task.status, TASK_STATUS)} · ${formatTime(task.updatedAt)}`)
        )))
        : h('p', { class: 'detail-text metric-unknown' }, '—')
    ),
    detailSection(
      '最近事件',
      recentEvents.length
        ? h('div', { class: 'mini-timeline' }, recentEvents.map((event) => eventItem(event, true)))
        : h('p', { class: 'detail-text metric-unknown' }, '—')
    )
  );

  openDrawer(display(agent.name, '员工详情'), body);
}

/* ---------- Departments ---------- */

function metricCell(value, formatter = displayNumber) {
  const hasValue = typeof value === 'number' && Number.isFinite(value);
  return h('td', { class: `num${hasValue ? '' : ' metric-unknown'}` }, hasValue ? formatter(value) : '—');
}

function renderDepartments() {
  const seq = ++state.routeSeq;
  const departments = asArray(state.overview && state.overview.departments);
  const colors = new Map(state.departments.map((item) => [item.id, item.color]));

  const rows = departments.map((department) => {
    const approvalRate = typeof department.approvalRate === 'number' ? department.approvalRate : null;
    const hasRate = approvalRate !== null && Number.isFinite(approvalRate);
    const pct = hasRate ? Math.max(0, Math.min(100, approvalRate)) : null;
    return h(
      'tr',
      {},
      h(
        'td',
        {},
        h(
          'div',
          { class: 'dept-cell' },
          h('span', { class: 'dept-swatch', style: { background: safeColor(colors.get(department.id)) } }),
          h('span', {},
            h('strong', {}, display(department.name, '未命名部门')),
            h('small', {}, display(department.id))
          )
        )
      ),
      metricCell(department.completed),
      metricCell(department.failed),
      metricCell(department.avgMinutes, displayMinutes),
      h('td', { class: `num${hasRate ? '' : ' metric-unknown'}` },
        hasRate
          ? h('span', { class: 'rate' },
            h('span', { class: 'rate-track', 'aria-hidden': 'true' },
              h('span', { class: 'rate-fill', style: { width: `${pct}%` } })),
            `${new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 }).format(pct)}%`)
          : '—'),
      metricCell(department.reworkCount),
      metricCell(department.backlog)
    );
  });

  const table = departments.length
    ? h(
      'div',
      { class: 'table-wrap' },
      h(
        'table',
        {},
        h('caption', { style: { position: 'absolute', width: '1px', height: '1px', overflow: 'hidden', clip: 'rect(0 0 0 0)' } }, '部门绩效指标'),
        h('thead', {}, h('tr', {},
          h('th', { scope: 'col' }, '部门'),
          h('th', { scope: 'col', class: 'num' }, '完成任务数'),
          h('th', { scope: 'col', class: 'num' }, '失败数'),
          h('th', { scope: 'col', class: 'num' }, '平均耗时'),
          h('th', { scope: 'col', class: 'num' }, '审核通过率'),
          h('th', { scope: 'col', class: 'num' }, '返工次数'),
          h('th', { scope: 'col', class: 'num' }, '积压量')
        )),
        h('tbody', {}, rows)
      )
    )
    : h('div', { class: 'panel-body' }, emptyNote('overview.departments 暂无数据'));

  const root = h(
    'div',
    { class: 'section-stack' },
    h('p', { class: 'page-intro' },
      '本页只读取 ', h('strong', {}, 'overview.departments'),
      '。契约未提供的字段统一显示 “—”，不以估算值补齐。'),
    panel('部门绩效矩阵', '按服务端返回顺序展示', h('div', { class: 'panel-body flush' }, table))
  );

  if (seq === state.routeSeq) {
    clear(els.view);
    els.view.appendChild(root);
  }
}

/* ---------- Messages & approvals ---------- */

function renderMessages() {
  const seq = ++state.routeSeq;
  const messages = state.messages;
  const approvals = state.approvals;
  const pendingApprovals = approvals.filter((item) => item && item.status === 'pending');
  const decidedApprovals = approvals.filter((item) => item && item.status !== 'pending');

  const messageList = messages.length
    ? h('div', { class: 'message-list', role: 'list' }, messages.map((message) => h(
      'article',
      { class: 'message-row', role: 'listitem' },
      h(
        'div',
        { class: 'message-head' },
        badge(message.kind, MESSAGE_KIND, 'no-dot'),
        h('span', { class: 'message-from' }, agentName(message.fromAgentId)),
        h('span', { class: 'message-to' }, `→ ${agentName(message.toAgentId)}`),
        h('span', { class: 'message-time' }, formatTime(message.ts))
      ),
      h('p', { class: 'message-body' }, display(message.body, '—')),
      message.taskId ? h('span', { class: 'message-task' }, `任务 ${message.taskId}`) : null
    )))
    : h('div', { class: 'panel-body' }, emptyNote('暂无消息'));

  const approvalList = pendingApprovals.length
    ? h('div', { class: 'approval-list' }, pendingApprovals.map((approval) => renderApproval(approval)))
    : h('div', { class: 'panel-body approval-empty' }, emptyNote('当前没有待审批请求'));
  const history = decidedApprovals.length
    ? panel(
      '已决记录',
      '仅供追溯，不可再次操作',
      h('div', { class: 'approval-list' }, decidedApprovals.map((approval) => renderApproval(approval)))
    )
    : null;

  const root = h(
    'div',
    { class: 'section-stack' },
    h(
      'div',
      { class: 'two-column' },
      panel(
        '消息流',
        'kind 决定标签颜色：指令 / 汇报 / 交接 / 审批 / 系统',
        h('div', { class: 'panel-body flush' }, messageList),
        { aside: h('span', { class: 'toolbar-note' }, `${messages.length} 条`) }
      ),
      panel(
        '审批队列',
        '通过 / 驳回会写入服务端并刷新列表',
        h('div', { class: 'approval-column' }, approvalList, history),
        { aside: h('span', { class: 'toolbar-note' }, `待处理 ${pendingApprovals.length}`) }
      )
    )
  );

  if (seq === state.routeSeq) {
    clear(els.view);
    els.view.appendChild(root);
  }
}

function renderApproval(approval) {
  const pending = approval && approval.status === 'pending';
  const approveBtn = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-success btn-sm',
      disabled: !pending,
      onclick: () => decideApproval(approval, 'approved')
    },
    '通过'
  );
  const rejectBtn = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-reject btn-sm',
      disabled: !pending,
      onclick: () => decideApproval(approval, 'rejected')
    },
    '驳回'
  );

  return h(
    'article',
    { class: 'approval-card' },
    h(
      'div',
      { class: 'approval-top' },
      h('span', { class: 'approval-kind' }, display(approval.kind, '未命名审批')),
      badge(approval.status, APPROVAL_STATUS)
    ),
    h('p', { class: 'approval-detail' }, display(approval.detail, '—')),
    h(
      'div',
      { class: 'approval-meta' },
      h('span', {}, `请求人 ${agentName(approval.requestedBy)}`),
      approval.taskId ? h('span', {}, `任务 ${approval.taskId}`) : null,
      h('span', {}, formatTime(approval.createdAt)),
      approval.decidedBy ? h('span', {}, `决策人 ${agentName(approval.decidedBy)}`) : null
    ),
    h(
      'div',
      { class: 'approval-actions' },
      approveBtn,
      rejectBtn,
      pending ? null : h('span', { class: 'decided-mark' }, formatTime(approval.decidedAt))
    )
  );
}

async function decideApproval(approval, status) {
  if (!approval || !approval.id) return;
  const verb = status === 'approved' ? '通过' : '驳回';
  if (!window.confirm(`确认${verb}审批「${display(approval.kind, approval.id)}」？`)) return;
  try {
    await apiSend(`/api/company/approvals/${encodeId(approval.id)}/decide`, 'POST', { status });
    toast(`审批已${verb}`, 'success');
    await loadApprovals();
    await loadOverview().catch(() => {});
    if (routeName() === 'messages') renderMessages();
  } catch (error) {
    toast(`审批操作失败：${error.message}`, 'error');
  }
}

/* ---------- 外部网页专家 ---------- */

async function loadExpertStatus() {
  try {
    const [status, conv] = await Promise.all([
      apiGet('/api/company/experts/status'),
      apiGet('/api/company/experts/conversations?limit=100').catch(() => ({ conversations: [] }))
    ]);
    state.expertStatus = status;
    state.expertConversations = conv.conversations || [];
    state.expertError = '';
  } catch (error) {
    state.expertStatus = null;
    state.expertConversations = [];
    state.expertError = error.message;
  }
}

async function openConversation(id) {
  state.selectedConversationId = id;
  renderExperts();
  try {
    const { conversation } = await apiGet(`/api/company/experts/conversations/${encodeId(id)}`);
    if (state.selectedConversationId === id) {
      state.expertDetail = conversation;
      renderExperts();
    }
  } catch (error) {
    toast(`读取对话失败：${error.message}`, 'error');
  }
}

const EXPERT_STATE_LABEL = {
  online: '已就绪',
  starting: '建立会话中',
  needs_login: '需人工确认',
  unknown: '状态未知'
};

function expertStateClass(value) {
  if (value === 'online') return 'ok';
  if (value === 'starting') return 'warn';
  if (value === 'needs_login') return 'bad';
  return 'muted';
}

function renderExperts() {
  const status = state.expertStatus;
  const now = new Date();
  const nodes = [];

  if (state.expertError) {
    nodes.push(panel('无法读取专家状态', '核心服务或适配层未就绪',
      h('div', { class: 'panel-body' }, emptyNote(state.expertError))));
    clear(els.view);
    for (const n of nodes) els.view.appendChild(n);
    return;
  }

  if (!status) {
    clear(els.view);
    els.view.appendChild(panel('加载中', '', h('div', { class: 'panel-body' }, emptyNote('正在读取 OpenTeam 状态…'))));
    return;
  }

  const daemon = status.daemon || {};
  const connected = Boolean(daemon.reachable) && Boolean(daemon.extensionConnected);

  // 接入状态卡
  const head = h('div', { class: 'section-stack' },
    h('p', { class: 'page-intro' },
      '网页专家通过 OpenTeam 复用你已登录的浏览器会话，',
      h('strong', {}, '不消耗模型 API 额度'),
      '。状态直接来自本机 OpenTeam daemon 与浏览器扩展，未能读取的一律显示「状态未知」。'),
    h('div', { class: 'expert-rail' },
      expertFact('本机 daemon', daemon.reachable ? `已连接 · 端口 ${daemon.port ?? '—'}` : '未运行', daemon.reachable ? 'ok' : 'bad'),
      expertFact('浏览器扩展', daemon.extensionConnected ? '已连接' : '未连接', daemon.extensionConnected ? 'ok' : 'bad'),
      expertFact('已登录平台', `${status.platforms.filter(p => p.state === 'online').length} / 4`, 'muted'),
      expertFact('检查时间', now.toLocaleTimeString('zh-CN', { hour12: false }), 'muted')
    )
  );
  nodes.push(head);

  // 未接入时的操作指引
  if (!connected) {
    const steps = [
      '① 在 Edge 打开 edge://extensions/，开启「开发人员模式」，点「加载解压缩的扩展」',
      '② 选择目录 OpenTeam 扩展构建产物目录（dist）',
      `③ 确认扩展 ID 为 ${'cnccbifloajlkjglmiojkpimjciamlpe'}`,
      '④ 点扩展图标打开 OpenTeam 页面，在设置里开启「本机智能体控制」',
      '⑤ 在该浏览器里分别登录 ChatGPT / Claude / Gemini / Grok',
      '⑥ 回到本页点「检测并初始化」'
    ];
    nodes.push(panel('接入尚未完成', '按顺序完成以下 6 步，然后重新检测',
      h('div', { class: 'panel-body' },
        h('ol', { class: 'expert-steps' }, steps.map(s => h('li', {}, s))),
        h('div', { class: 'expert-actions' },
          h('button', { type: 'button', class: 'btn primary', onclick: async (e) => {
            const btn = e.currentTarget; btn.disabled = true; btn.textContent = '初始化中…';
            try {
              const r = await apiSend('/api/company/experts/setup', 'POST', {});
              toast(`初始化完成：会话 ${r.chatId}`, 'success');
              await loadExpertStatus(); renderExperts();
            } catch (err) {
              toast(err.message, 'error');
            } finally { btn.disabled = false; btn.textContent = '检测并初始化'; }
          } }, '检测并初始化')
        )
      )
    ));
  }

  // 四个平台
  const platformCards = status.platforms.map((p) => {
    const cls = expertStateClass(p.state);
    return h('div', { class: `expert-card ${cls}` },
      h('div', { class: 'expert-card-head' },
        h('span', { class: 'expert-platform' }, PLATFORM_LABEL[p.id] || p.id),
        h('span', { class: `expert-dot ${cls}` })
      ),
      h('div', { class: 'expert-state' }, p.label || EXPERT_STATE_LABEL[p.state] || '状态未知'),
      h('div', { class: 'expert-meta' },
        h('span', {}, '角色：' + display(p.roleName, '—')),
        h('span', {}, '会话：' + display(p.chatId ? String(p.chatId).slice(0, 12) : '', '—'))
      ),
      p.certainty === 'suspected'
        ? h('p', { class: 'expert-caveat' }, '扩展报告该角色出错，但 CLI 不返回原因，无法区分「未登录」与「页面改版」。')
        : null
    );
  });
  nodes.push(panel('四个平台', '每个平台是一个独立网页会话', h('div', { class: 'panel-body' }, h('div', { class: 'expert-grid' }, platformCards))));

  // 发任务（只有扩展已连接才允许，避免发出注定失败的请求）
  const chatId = status.chats?.[0]?.id || status.platforms.find(p => p.chatId)?.chatId || null;
  nodes.push(panel('让网页专家工作', connected && chatId
    ? '任务会真实发到你已登录的网页会话，并把完整往返存档'
    : '接入完成后可使用',
    h('div', { class: 'panel-body' },
      h('label', { class: 'expert-label', for: 'expertPrompt' }, '任务内容'),
      h('textarea', {
        id: 'expertPrompt', rows: 4, class: 'expert-textarea',
        placeholder: connected ? '例如：请评估「用 SQLite 做任务中心」的扩展性与风险，给出三条具体建议。' : '扩展未连接，暂不可发送',
        disabled: !(connected && chatId) ? true : undefined,
      }),
      h('div', { class: 'expert-actions' },
        h('label', { class: 'expert-inline' }, '对象',
          h('select', { id: 'expertTarget', class: 'expert-select', disabled: !(connected && chatId) ? true : undefined },
            h('option', { value: 'all' }, '全部专家'),
            status.platforms.map(p => h('option', { value: p.id }, PLATFORM_LABEL[p.id] || p.id))
          )
        ),
        h('button', {
          type: 'button', class: 'btn primary',
          disabled: !(connected && chatId) ? true : undefined,
          onclick: async (e) => {
            const text = ($('#expertPrompt') || {}).value || '';
            if (!text.trim()) { toast('请输入任务内容', 'error'); return; }
            const btn = e.currentTarget;
            btn.disabled = true; btn.textContent = '等待专家回复…（可能要 1-3 分钟）';
            try {
              const r = await apiSend('/api/company/experts/task', 'POST', {
                chatId, target: ($('#expertTarget') || {}).value || 'all', content: text.trim(),
              });
              toast(`收到 ${r.replies?.length || 0} 条回复，已存档 ${r.saved || 0} 条`, r.timedOut ? 'error' : 'success');
              await loadExpertStatus();
              renderExperts();
            } catch (err) {
              toast(err.message, 'error');
            } finally { btn.disabled = false; btn.textContent = '发送并等待回复'; }
          }
        }, '发送并等待回复')
      ),
      h('p', { class: 'expert-caveat' },
        '所有回复会保存到本地 SQLite。若专家回复超时，页面会显示超时而不是编造内容。')
    )
  ));

  // 对话历史
  const convs = state.expertConversations || [];
  const list = convs.length
    ? h('div', { class: 'conv-list' }, convs.map(c => h('button', {
      type: 'button',
      class: `conv-item${state.selectedConversationId === c.id ? ' active' : ''}`,
      onclick: () => openConversation(c.id)
    },
      h('span', { class: 'conv-top' },
        h('span', { class: 'conv-platform' }, PLATFORM_LABEL[c.platform] || c.platform),
        h('span', { class: 'conv-count' }, `${c.messageCount} 条`)
      ),
      h('span', { class: 'conv-role' }, display(c.roleName, c.id)),
      h('span', { class: 'conv-time' }, c.lastMessageAt ? formatTime(c.lastMessageAt) : '—')
    )))
    : emptyNote('还没有对话记录。专家接入后，每次真实问答都会存档在这里。');

  const detail = state.expertDetail && state.expertDetail.id === state.selectedConversationId ? state.expertDetail : null;
  const detailBody = detail
    ? h('div', { class: 'conv-thread' }, (detail.messages || []).map(m => h('div', { class: `bubble ${m.role === 'user' ? 'me' : 'them'}` },
      h('div', { class: 'bubble-meta' }, `${m.role === 'user' ? 'Codex' : display(m.author, '专家')} · ${formatTime(m.ts)}`),
      h('div', { class: 'bubble-text' }, m.content)
    )))
    : (state.selectedConversationId ? emptyNote('读取中…') : emptyNote('从左侧选择一个会话查看完整对话。'));

  nodes.push(panel('对话历史', '真实往返记录，按会话归档；可在数据集外另行检索',
    h('div', { class: 'panel-body' },
      h('div', { class: 'conv-wrap' },
        h('div', { class: 'conv-side' }, list),
        h('div', { class: 'conv-main' }, detailBody)
      ),
      h('div', { class: 'expert-actions' },
        h('input', { type: 'search', id: 'expertSearch', placeholder: '搜索对话内容…', class: 'expert-search' }),
        h('button', { type: 'button', class: 'btn', onclick: async () => {
          const q = ($('#expertSearch') || {}).value || '';
          if (!q.trim()) { toast('请输入搜索词', 'error'); return; }
          try {
            const { hits } = await apiGet(`/api/company/experts/search?q=${encodeURIComponent(q)}`);
            els.drawerTitle.textContent = `检索「${q}」`;
            clear(els.drawerBody);
            els.drawerBody.appendChild(hits.length
              ? h('div', { class: 'conv-thread' }, hits.map(m => h('div', { class: 'bubble them' },
                  h('div', { class: 'bubble-meta' }, `${PLATFORM_LABEL[m.platform] || m.platform} · ${formatTime(m.ts)}`),
                  h('div', { class: 'bubble-text' }, m.content))))
              : emptyNote('没有匹配的对话'));
            els.drawer.showModal();
          } catch (e) { toast(e.message, 'error'); }
        } }, '搜索')
      )
    )
  ));

  if (status.limitations && status.limitations.length) {
    nodes.push(panel('本系统无法确定的事', '来自 OpenTeam 的真实能力边界', h('div', { class: 'panel-body' },
      h('ul', { class: 'expert-limits' }, status.limitations.map(x => h('li', {}, x))))));
  }

  clear(els.view);
  for (const n of nodes) els.view.appendChild(n);
}

const PLATFORM_LABEL = { chatgpt: 'ChatGPT', claude: 'Claude', gemini: 'Gemini', grok: 'Grok' };

function expertFact(label, value, kind) {
  return h('div', { class: `expert-fact ${kind || ''}` },
    h('span', { class: 'expert-fact-label' }, label),
    h('span', { class: 'expert-fact-value' }, value));
}

/* ---------- Meetings ---------- */

function meetingById(id) {
  return state.meetings.find((meeting) => meeting && meeting.id === id) || null;
}

function renderMeetings() {
  const seq = ++state.routeSeq;
  const meetings = state.meetings;
  let selected = meetingById(state.selectedMeetingId);
  if (!selected && meetings.length) {
    selected = meetings[0];
    state.selectedMeetingId = selected.id;
  }

  const list = meetings.length
    ? h('div', { class: 'meeting-list', role: 'list' }, meetings.map((meeting) => {
      const active = selected && selected.id === meeting.id;
      return h(
        'button',
        {
          type: 'button',
          class: `meeting-item${active ? ' active' : ''}`,
          'aria-pressed': active ? 'true' : 'false',
          onclick: () => {
            state.selectedMeetingId = meeting.id;
            renderMeetings();
          }
        },
        h(
          'span',
          { class: 'meeting-item-top' },
          h('span', { class: 'meeting-title' }, display(meeting.title, '未命名会议')),
          badge(meeting.status, MEETING_STATUS)
        ),
        h('span', { class: 'meeting-topic' }, display(meeting.topic, '—')),
        h('span', { class: 'meeting-sub' },
          `第 ${displayNumber(meeting.round)} 轮 · ${asArray(meeting.participants).length} 位参与者 · ${formatTime(meeting.createdAt)}`)
      );
    }))
    : h('div', { class: 'panel-body' }, emptyNote('暂无会议'));

  const detail = selected
    ? renderMeetingDetail(selected)
    : h('div', { class: 'panel-body' }, emptyNote('选择一场会议查看多轮发言与结论'));

  const root = h(
    'div',
    { class: 'section-stack' },
    h(
      'div',
      { class: 'meetings-layout' },
      panel('会议列表', `${meetings.length} 场`, h('div', { class: 'panel-body flush' }, list)),
      selected
        ? h('section', { class: 'panel' }, detail)
        : panel('会议详情', '—', detail)
    )
  );

  if (seq === state.routeSeq) {
    clear(els.view);
    els.view.appendChild(root);
  }
}

function renderMeetingDetail(meeting) {
  const turns = asArray(meeting.turns);
  const participants = asArray(meeting.participants);

  const turnList = turns.length
    ? h('div', { class: 'turns', role: 'list', 'aria-label': '会议多轮发言' }, turns.map((turn) => h(
      'div',
      { class: 'turn', role: 'listitem' },
      h('span', { class: 'turn-round' }, `ROUND ${displayNumber(turn.round)}`),
      h(
        'div',
        { class: 'turn-body' },
        h(
          'div',
          { class: 'turn-top' },
          h('span', { class: 'turn-agent' }, agentName(turn.agentId)),
          h('span', { class: 'turn-time' }, formatTime(turn.ts))
        ),
        h('p', { class: 'turn-content' }, display(turn.content, '—')),
        asArray(turn.refs).length
          ? h('div', { class: 'turn-refs' }, asArray(turn.refs).map((ref) => tag(
            typeof ref === 'string' ? ref : JSON.stringify(ref), 'mono')))
          : null
      )
    )))
    : h('div', { class: 'panel-body' }, emptyNote('本场会议尚无发言'));

  return h(
    'div',
    {},
    h(
      'header',
      { class: 'meeting-detail-head' },
      h('h3', {}, display(meeting.title, '未命名会议')),
      h('p', {}, display(meeting.topic, '—')),
      h(
        'div',
        { class: 'meeting-meta' },
        badge(meeting.status, MEETING_STATUS),
        h('span', { class: 'tag' }, `主持人 ${agentName(meeting.hostAgentId)}`),
        h('span', { class: 'tag' }, `轮次 ${displayNumber(meeting.round)}`),
        h('span', { class: 'tag' }, `开始 ${formatTime(meeting.createdAt)}`),
        meeting.endedAt ? h('span', { class: 'tag' }, `结束 ${formatTime(meeting.endedAt)}`) : null
      )
    ),
    h(
      'div',
      { class: 'meeting-meta', style: { padding: '10px 18px 0' } },
      participants.length
        ? participants.map((id) => h('span', { class: 'tag mono' }, display(id)))
        : h('span', { class: 'tag' }, '参与者 —')
    ),
    turnList,
    h(
      'footer',
      { class: 'conclusion' },
      h('h4', {}, '会议结论'),
      h('p', {}, display(meeting.conclusion, '—'))
    )
  );
}

/* ---------- Drawer / routing ---------- */

function openDrawer(title, body) {
  els.drawerTitle.textContent = title;
  clear(els.drawerBody);
  els.drawerBody.appendChild(body);
  if (!els.drawer.open) els.drawer.showModal();
  window.setTimeout(() => els.drawerClose.focus(), 40);
}

function closeDrawer() {
  if (els.drawer.open) els.drawer.close();
}

function routeName() {
  const raw = location.hash.replace(/^#\/?/, '').split('?')[0];
  return Object.prototype.hasOwnProperty.call(ROUTES, raw) ? raw : 'overview';
}

function setHeader(route) {
  const meta = ROUTES[route];
  els.pageKicker.textContent = meta.kicker;
  els.pageTitle.textContent = meta.title;
  els.pageSubtitle.textContent = meta.subtitle;
  document.title = `${meta.title} · Codex AI Company`;
  for (const link of document.querySelectorAll('.nav-link')) {
    const active = link.dataset.route === route;
    link.classList.toggle('active', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}

function loadingView() {
  clear(els.view);
  els.view.appendChild(h('div', { class: 'skeleton', role: 'status' }, '正在读取公司数据…'));
}

async function loadOverview() {
  state.overview = await apiGet('/api/company/overview');
  if (state.overview && typeof state.overview.paused === 'boolean') {
    updatePaused(state.overview.paused);
  }
  for (const event of asArray(state.overview && state.overview.recentEvents)) {
    if (event && event.id) state.knownEventIds.add(event.id);
  }
}

async function loadAgents() {
  const data = await apiGet('/api/company/agents');
  state.agents = asArray(data && data.agents);
}

async function loadDepartments() {
  const data = await apiGet('/api/company/departments');
  state.departments = asArray(data && data.departments);
}

async function loadTree() {
  const data = await apiGet('/api/company/tasks/tree');
  state.tree = asArray(data && data.tree);
}

async function loadEvents() {
  const data = await apiGet('/api/company/events?limit=100');
  const events = asArray(data && data.events);
  state.events = events;
  for (const event of events) {
    if (event && event.id) state.knownEventIds.add(event.id);
  }
}

async function loadMessages() {
  const data = await apiGet('/api/company/messages?limit=100');
  state.messages = asArray(data && data.messages);
}

async function loadMeetings() {
  const data = await apiGet('/api/company/meetings');
  state.meetings = asArray(data && data.meetings);
}

async function loadApprovals() {
  const data = await apiGet('/api/company/approvals');
  state.approvals = asArray(data && data.approvals);
}

async function loadHealth() {
  try {
    state.health = await apiGet('/api/company/health');
  } catch {
    state.health = null;
  }
  updateServiceMeta();
}

async function route() {
  const routeKey = routeName();
  const seq = ++state.routeSeq;
  setHeader(routeKey);
  loadingView();
  if (location.hash !== `#/${routeKey}`) {
    history.replaceState(null, '', `#/${routeKey}`);
  }

  try {
    if (routeKey === 'overview') {
      await Promise.all([loadOverview(), loadHealth()]);
      if (seq === state.routeSeq) renderOverview();
      return;
    }

    if (routeKey === 'tasks') {
      await Promise.all([loadTree(), loadAgents(), loadDepartments(), loadEvents(), loadHealth()]);
      if (seq === state.routeSeq) renderTasks();
      return;
    }

    if (routeKey === 'agents') {
      await Promise.all([loadAgents(), loadDepartments(), loadEvents(), loadTree(), loadHealth()]);
      if (seq === state.routeSeq) renderAgents();
      return;
    }

    if (routeKey === 'departments') {
      await Promise.all([loadOverview(), loadDepartments(), loadHealth()]);
      if (seq === state.routeSeq) renderDepartments();
      return;
    }

    if (routeKey === 'messages') {
      await Promise.all([loadMessages(), loadApprovals(), loadAgents(), loadHealth()]);
      if (seq === state.routeSeq) renderMessages();
      return;
    }

    if (routeKey === 'meetings') {
      await Promise.all([loadMeetings(), loadAgents(), loadHealth()]);
      if (seq === state.routeSeq) renderMeetings();
      return;
    }

    if (routeKey === 'experts') {
      await loadExpertStatus();
      if (seq === state.routeSeq) renderExperts();
    }
  } catch (error) {
    if (seq !== state.routeSeq) return;
    clear(els.view);
    els.view.appendChild(
      h(
        'div',
        { class: 'panel' },
        h(
          'div',
          { class: 'panel-body' },
          h('h2', { class: 'section-title' }, '这是公网静态外壳，读不到本机数据'),
          h('p', { class: 'page-intro', style: { marginTop: '6px' } },
            '本页面托管在 GitHub Pages 上，而实时数据在你自己电脑的本地服务里（只监听 127.0.0.1）。' +
            '公网页面无法直接访问本机服务，所以这里显示为空。'),
          h('p', { class: 'page-intro', style: { marginTop: '6px', opacity: '.7' } },
            '错误详情：' + (error && error.message ? error.message : '未知')),
          h('div', { style: { marginTop: '14px', display: 'flex', gap: '10px', flexWrap: 'wrap' } },
            h('a', { class: 'btn btn-primary', href: 'http://127.0.0.1:4311/', target: '_blank', rel: 'noopener' },
              '打开本机实时仪表盘'),
            h('button', { type: 'button', class: 'btn', onclick: route }, '重试')),
          h('p', { class: 'section-note', style: { marginTop: '14px' } },
            '本机启动命令：node scripts/launch.mjs')
        )
      )
    );
  }
}

/* ---------- SSE ---------- */

function handleStreamEvent(kind, payload) {
  if (kind === 'snapshot') {
    if (!payload || typeof payload !== 'object') return;
    state.overview = payload;
    if (typeof payload.paused === 'boolean') updatePaused(payload.paused);
    for (const event of asArray(payload.recentEvents)) {
      if (event && event.id) state.knownEventIds.add(event.id);
    }
    const routeKey = routeName();
    if (routeKey === 'overview') renderOverview();
    if (routeKey === 'departments') renderDepartments();
    return;
  }

  if (kind === 'event') {
    if (!payload || typeof payload !== 'object') return;
    if (payload.id && state.knownEventIds.has(payload.id)) return;
    if (payload.id) state.knownEventIds.add(payload.id);
    state.events.unshift(payload);
    state.events = state.events.slice(0, 100);

    const routeKey = routeName();
    if (routeKey === 'overview' && state.overview) {
      state.overview.recentEvents = [payload, ...asArray(state.overview.recentEvents)].slice(0, 50);
      renderOverview();
    } else if (routeKey === 'tasks' && state.selectedTaskId) {
      renderTasks();
    }
  }
}

function parseStreamBlock(block) {
  let eventName = 'message';
  const dataLines = [];
  for (const line of block.split(/\r?\n/)) {
    if (line.startsWith(':')) continue;
    if (line.startsWith('event:')) eventName = line.slice(6).trim();
    else if (line.startsWith('data:')) dataLines.push(line.slice(5).replace(/^ /, ''));
  }
  if (dataLines.length === 0) return;
  let payload;
  try {
    payload = JSON.parse(dataLines.join('\n'));
  } catch {
    return;
  }
  handleStreamEvent(eventName, payload);
}

function scheduleReconnect() {
  if (state.reconnectTimer) return;
  const delay = Math.min(5000 * Math.pow(1.5, state.reconnectAttempt), 30000);
  state.reconnectAttempt += 1;
  setConnection('offline');
  state.reconnectTimer = window.setTimeout(() => {
    state.reconnectTimer = null;
    connectStream();
  }, delay);
}

function connectStream() {
  if (state.stream) {
    state.stream.close();
    state.stream = null;
  }
  setConnection('connecting');
  let source;
  try {
    source = new EventSource(apiUrl('/api/stream'));
  } catch {
    scheduleReconnect();
    return;
  }
  state.stream = source;

  const openHandler = () => {
    state.reconnectAttempt = 0;
    setConnection('online');
    loadHealth();
  };
  const snapshotHandler = (event) => {
    try {
      handleStreamEvent('snapshot', JSON.parse(event.data));
    } catch {
      /* malformed payloads are ignored */
    }
  };
  const eventHandler = (event) => {
    try {
      handleStreamEvent('event', JSON.parse(event.data));
    } catch {
      /* malformed payloads are ignored */
    }
  };

  source.addEventListener('open', openHandler);
  source.addEventListener('snapshot', snapshotHandler);
  source.addEventListener('event', eventHandler);
  source.addEventListener('error', () => {
    setConnection('offline');
    source.close();
    if (state.stream === source) state.stream = null;
    scheduleReconnect();
  });
}

/* ---------- Controls ---------- */

async function stopAll() {
  const confirmed = window.confirm(
    '确认停止全部智能体？\n\n这将暂停接受新任务，并把所有未完成任务标记为 cancelled。此操作不删除数据，可在之后恢复。'
  );
  if (!confirmed) return;
  els.stopBtn.disabled = true;
  try {
    const result = await apiSend('/api/company/control/stop-all', 'POST', {});
    const count = result && typeof result.stopped === 'number' ? result.stopped : null;
    toast(count === null ? '已停止全部智能体' : `已停止全部智能体，影响 ${count} 项任务`, 'success');
    updatePaused(true);
    await loadOverview();
    if (routeName() === 'overview') renderOverview();
  } catch (error) {
    toast(`停止失败：${error.message}`, 'error');
    els.stopBtn.disabled = false;
  }
}

async function resumeAll() {
  els.resumeBtn.disabled = true;
  try {
    await apiSend('/api/company/control/resume', 'POST', {});
    toast('公司已恢复运行', 'success');
    updatePaused(false);
    await loadOverview();
    if (routeName() === 'overview') renderOverview();
  } catch (error) {
    toast(`恢复失败：${error.message}`, 'error');
    updatePaused(state.stopped);
  }
}

/* ---------- Bootstrap ---------- */

function cacheElements() {
  els.view = $('#view');
  els.pageTitle = $('#pageTitle');
  els.pageKicker = $('#pageKicker');
  els.pageSubtitle = $('#pageSubtitle');
  els.connection = $('#connectionStatus');
  els.connectionText = $('#connectionText');
  els.pauseBadge = $('#pauseBadge');
  els.serviceMeta = $('#serviceMeta');
  els.stopBtn = $('#stopAllBtn');
  els.resumeBtn = $('#resumeBtn');
  els.drawer = $('#drawer');
  els.drawerTitle = $('#drawerTitle');
  els.drawerBody = $('#drawerBody');
  els.drawerClose = $('#drawerClose');
  els.toastStack = $('#toastStack');
}

function bindControls() {
  els.stopBtn.addEventListener('click', stopAll);
  els.resumeBtn.addEventListener('click', resumeAll);
  els.drawerClose.addEventListener('click', closeDrawer);
  els.drawer.addEventListener('click', (event) => {
    if (event.target === els.drawer) closeDrawer();
  });
  window.addEventListener('hashchange', route);
  window.addEventListener('beforeunload', () => {
    if (state.stream) state.stream.close();
    if (state.reconnectTimer) window.clearTimeout(state.reconnectTimer);
  });
}

function init() {
  cacheElements();
  bindControls();
  updatePaused(false);
  if (!location.hash) history.replaceState(null, '', '#/overview');
  route();
  connectStream();
}

init();






