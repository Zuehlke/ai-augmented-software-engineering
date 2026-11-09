// The page of `flows watch`. Every 1.5 seconds it asks the server for the state (/api/state, see state.ts) and
// draws it: the pipeline map, what waits for you, the loops, the worker's output. What you decide
// goes to /api/action (see actions.ts). The sections below: talking to the server, drawing each part, the dialogs,
// the tooltips with the commands, and the wiring.

let state = null; // the last answer of /api/state
const $ = (id) => document.getElementById(id);
// Escapes text for HTML. Every attribute below is in double quotes, so ' needs no escaping.
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const dollars = (c) => (c === null ? 'unknown' : `$${(c ?? 0).toFixed(2)}`);
// The tooltip, one element, kept here: it moves into a dialog while it shows there, and a dialog drawn again
// would take it with it
const tip = $('tip');

// ── talking to the server ─────────────────────────────────────────────────────────────────────────

async function refresh() {
  if (document.hidden) return; // nobody looks: no need to ask
  try {
    state = await (await fetch('/api/state')).json();
  } catch {
    draw($('needs'), '<div class="need"><span class="text">flows watch stopped. Start it again: task flows:watch</span></div>');
    return;
  }
  render();
}

// Sends what you decided. The dialog closes once the server took it, else it stays, with what you typed.
async function act(action) {
  let res;
  try {
    res = await fetch('/api/action', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(action) });
  } catch {
    return toast("Couldn't reach flows watch. Is it still running?");
  }
  const { message } = await res.json().catch(() => ({ message: `flows watch answered ${res.status}.` }));
  if (res.ok) closeDialog();
  toast(message);
  refresh();
}

let toastTimer;
function toast(text) {
  // A link in the message, such as a merge request's, opens in a new tab
  $('toast').innerHTML = esc(text).replace(/https:\/\/[^\s<]+/g, (url) => `<a href="${url}" target="_blank" rel="noopener">${url}</a>`);
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($('toast').hidden = true), /https:\/\//.test(text) ? 15000 : 6000); // a link needs time to click
}

// Puts the HTML into a part of the page, only when it changed: what has the focus, or is selected, stays
function draw(el, html) {
  if (el.dataset.drawn === html) return false;
  el.innerHTML = html;
  el.dataset.drawn = html;
  return true;
}

// ── drawing ───────────────────────────────────────────────────────────────────────────────────────

function render() {
  $('branch').textContent = state.branch ?? '';
  for (const [what, ok] of [['temporal', state.temporal], ['worker', state.worker]]) {
    $(`${what}Dot`).className = `dot ${ok ? 'ok' : 'no'}`;
    $(`${what}Text`).textContent = `${what === 'temporal' ? 'Temporal' : 'Worker'}${ok ? '' : ' (not running)'}`;
  }
  document.querySelectorAll('[data-agent]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.agent === state.agent)));
  renderNeeds();
  renderPipeline();
  retip();
}

// What the button next to each need says
const ACTION = { approveSpecification: 'Decide', approvePlan: 'Decide', decideMerge: 'Decide', answer: 'Answer', failed: 'Details', stuck: 'Details' };

function renderNeeds() {
  let html;
  if (!state.temporal) html = '<div class="need"><span class="text">Temporal isn\'t running. Start it and the worker: task flows:start</span></div>';
  else if (!state.worker) html = '<div class="need"><span class="text">The worker isn\'t running, so nothing moves. Start it: task flows:start. Its output: flows logs</span></div>';
  else if (!state.needs.length) html = '<div class="need quiet"><span class="text">Nothing waits for you.</span></div>';
  else html = state.needs.map((n, i) => `<div class="need">⚑<span class="text">${esc(n.text)}</span><button type="button" class="btn you" data-need="${i}" ${needCmd(n)}>${ACTION[n.kind]}</button></div>`).join('');
  draw($('needs'), html);
}

// The command behind a need's button: a checkpoint's is its box's, see BOXES in workflows/map.ts
function needCmd(n) {
  const checkpoint = { approveSpecification: 'specification', approvePlan: 'plan', decideMerge: 'merge' }[n.kind];
  const box = state.boxes.find((b) => b.checkpoint === checkpoint);
  if (box) return cmd(box.command, box.note);
  if (n.kind === 'answer') return cmd(`flows answer ${n.workflowId} "<answer>"`, 'The next run gets your answer');
  return n.kind === 'failed' ? cmd(`flows status ${n.workflowId}`, 'Why it failed') : cmd('flows logs', 'What the worker says');
}
const cmd = (command, note) => `data-cmd="${esc(command)}" data-note="${esc(note)}"`;

// The map: the rows' names on the left, one column per box of BOXES, a stage over its boxes
function renderPipeline() {
  const { boxes, stages, current, pipeline } = state;
  const curStage = current >= 0 ? boxes[current].stage : -1;
  const col = (i) => i + 2;
  const span = (si) => {
    const inStage = boxes.map((b, i) => [b, i]).filter(([b]) => b.stage === si).map(([, i]) => i);
    return `${col(inStage[0])} / ${col(inStage.at(-1)) + 1}`;
  };
  let h = '<div class="lbl" style="grid-column:1;grid-row:1">Stage</div>';
  stages.forEach((st, si) => (h += `<div class="stage${si === curStage ? ' active' : ''}" style="grid-column:${span(si)};grid-row:1">${esc(st.name)}</div>`));

  h += '<div class="lbl" style="grid-column:1;grid-row:2;align-self:end;padding-bottom:var(--s3)">Step<small>flows status</small></div>';
  boxes.forEach((b, i) => {
    const step = esc(b.steps[0]).replace(/^waiting for your /, 'waiting for your<br>');
    h += `<div class="step${i === current ? ' cur' : ''}" style="grid-column:${col(i)};grid-row:2" ${cmd('flows status pipeline', 'The step, as flows status says it')}>${step}</div>`;
  });

  h += '<div class="lbl" style="grid-column:1;grid-row:3">Who<small>an agent, or you</small></div>';
  boxes.forEach((b, i) => {
    const action = boxAction(b, i);
    h += `<div class="box who-${b.who} ${b.state}${b.many ? ' many' : ''}" id="box-${i}" data-box="${i}" style="grid-column:${col(i)};grid-row:3" ${cmd(b.command, b.note)}${action ? ' role="button" tabindex="0"' : ''}>
      <div class="t">${esc(b.name)}</div><div class="s">${subline(b).map((part) => `<span>${esc(part)}</span>`).join(' · ')}</div>${pill(b)}</div>`;
  });

  h += '<div class="lbl" style="grid-column:1;grid-row:4">Sent back</div><div class="back" style="grid-column:2 / -1;grid-row:4"></div>';
  h += '<div class="lbl" style="grid-column:1;grid-row:5;align-self:start;padding-top:var(--s2)">Handoff<small>what it leaves</small></div>';
  stages.forEach((st, si) => {
    const reached = pipeline?.state === 'done' || curStage >= si;
    h += `<div class="handoff${reached ? '' : ' dimmed'}" style="grid-column:${span(si)};grid-row:5">${esc(st.handoff)}</div>`;
  });
  h += '<svg class="arcs" id="arcs" aria-hidden="true"></svg>';

  const map = $('map');
  map.style.gridTemplateColumns = `var(--label) repeat(${boxes.length}, minmax(112px, 1fr))`;
  map.style.minWidth = `${132 + boxes.length * 128}px`;
  if (draw(map, h)) drawArcs();
  $('cost').textContent = pipeline ? `cost so far ${dollars(pipeline.cost)}` : '';

  // The loops, and what you can start on its own
  const implement = state.ready.length ? `<button type="button" class="btn run" id="implement" ${cmd('flows ralph <task>', 'A loop of its own, on one ready task')}>Implement a task…</button>` : '';
  const STATE = { running: '● running', you: '⚑ needs you', failed: '✗ failed', done: '✓ done', stopped: '– stopped' };
  draw($('loops'), state.loops.length
    ? state.loops.map((l, i) => `<button type="button" class="loop ${l.state}" data-loop="${i}" ${cmd(`flows status ${l.workflowId}`, 'What this loop is doing')}><span class="id">${esc(l.task)}</span><span class="tt">${esc(l.title)}</span><span class="st">${STATE[l.state]}</span><span class="id">${l.run ? `run ${l.run}` : ''}</span><span class="note">${esc(l.question ? 'the judge asks a question' : l.failure ?? (l.inReview ? 'in review' : l.merged === false ? 'not merged' : l.merged ? 'merged' : ''))}</span></button>`).join('') + (implement ? `<div>${implement}</div>` : '')
    : `<div class="empty"><span>No loops yet. Approve a plan, or implement a ready task on its own.</span>${implement}</div>`);

  // The worker's output follows the new lines, unless you scrolled up to read
  const log = $('log');
  const text = state.log.length ? state.log.join('\n') : 'Nothing yet. Everything the agents print shows up here, and in flows logs.';
  if (log.textContent !== text) {
    const following = log.scrollTop + log.clientHeight >= log.scrollHeight - 8;
    log.textContent = text;
    if (following) log.scrollTop = log.scrollHeight;
  }
}

// What a box says under its name, in parts that wrap as a whole: an agent's model and runs, a checkpoint's decision,
// or what it does now. A model is named without its claude- prefix, so Copilot's ids fit the box.
function subline(b) {
  const model = b.model?.replace(/^claude-/, '');
  if (b.who === 'agent' && b.state === 'running') return b.role === 'implement' ? [b.label] : [model, `run ${state.pipeline?.run ?? 1}/${b.runs}`];
  if (b.who === 'agent') return [model, b.runs && `≤${b.runs} runs`].filter(Boolean);
  if (b.who === 'you') return [b.state === 'todo' ? 'your decision' : b.label];
  return ['plain code'];
}

// What checks a box's work, on its bottom edge: the judge, the tests, or nothing. While the judge checks, it says so.
function pill(b) {
  if (b.who === 'you') return '';
  if (b.judging) return '<span class="pill judging">⚖ checking</span>';
  if (b.check) return `<span class="pill">${esc(b.check)}${b.who === 'agent' ? ' ↺' : ''}</span>`;
  return '<span class="pill none">no judge</span>';
}

// What clicking a box does: start the pipeline, open the decision it waits for, or implement a task on its own
function boxAction(b, i) {
  if (b.role === 'research' && state.pipeline?.state !== 'running') return openRequest;
  if (b.checkpoint && i === state.current) {
    const need = state.needs.find((n) => ['approveSpecification', 'approvePlan', 'decideMerge'].includes(n.kind));
    if (need) return () => openNeed(need);
  }
  if (b.role === 'implement' && state.ready.length) return pickTask;
  return undefined;
}

// The arrows between the boxes, and where a checkpoint sends its handoff back: dashed until it's in play
function drawArcs() {
  const base = $('map').getBoundingClientRect();
  const box = (i) => $(`box-${i}`).getBoundingClientRect();
  const marker = (id, color, size = 7) => `<marker id="${id}" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="${size}" markerHeight="${size}" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="${color}"/></marker>`;
  let out = `<defs>${marker('ah', 'var(--you)')}${marker('ahd', 'var(--dim)')}${marker('af', 'var(--line)', 6)}</defs>`;
  for (let i = 0; i < state.boxes.length - 1; i++) {
    const a = box(i), b = box(i + 1), y = a.top + a.height / 2 - base.top;
    out += `<path d="M${a.right - base.left + 2} ${y} H${b.left - base.left - 3}" stroke="var(--line)" stroke-width="1.4" fill="none" marker-end="url(#af)"/>`;
  }
  state.boxes.forEach((b, i) => {
    if (b.sendsBackTo === undefined) return;
    const from = box(i), to = box(b.sendsBackTo);
    const x1 = from.left + from.width / 2 - base.left, x2 = to.left + 14 - base.left;
    const y0 = from.bottom - base.top + 14, yl = from.bottom - base.top + 36;
    const times = state.pipeline?.revised?.[b.checkpoint] ?? 0;
    const live = i === state.current || times > 0;
    const color = live ? 'var(--you)' : 'var(--dim)';
    out += `<path d="M${x1} ${y0} V${yl} H${x2} V${to.bottom - base.top + 4}" stroke="${color}" stroke-width="1.4" fill="none" ${live ? '' : 'stroke-dasharray="4 3"'} marker-end="url(#${live ? 'ah' : 'ahd'})"/>`;
    out += `<text x="${(x1 + x2) / 2}" y="${yl + 18}" text-anchor="middle" fill="${color}" font-family="system-ui, sans-serif" font-size="12" font-weight="500">${esc(b.sendsBack + (times ? ` · ${times}×` : ''))}</text>`;
  });
  $('arcs').innerHTML = out;
}

// ── dialogs ───────────────────────────────────────────────────────────────────────────────────────

// A dialog: its title, its body, and its buttons, each [label, class, what it does, its command]
function openDialog(title, body, buttons, cancel = 'Later') {
  const d = $('dialog');
  d.className = '';
  hideTip(); // out of the dialog first, which is drawn again below
  const button = ([label, cls, , command], i) => `<button type="button" class="btn ${cls}" data-b="${i}" ${command ? `data-cmd="${esc(command)}"` : ''}>${esc(label)}</button>`;
  d.innerHTML = `<h3>${esc(title)}</h3>${body}<div class="actions">${buttons.map(button).join('')}<button type="button" class="btn" data-close>${esc(cancel)}</button></div>`;
  d.onclick = (e) => {
    const b = e.target.closest('[data-b]');
    if (b) buttons[b.dataset.b][2]();
    if (e.target.closest('[data-close]')) closeDialog();
  };
  if (!d.open) d.showModal();
  d.querySelector('textarea, input, select, [data-b], [data-close]')?.focus();
}

function closeDialog() {
  hideTip();
  if ($('dialog').open) $('dialog').close();
}

function openRequest() {
  openDialog('Create feature request', '<p class="dim">The research agent writes the specification, you approve it, the design and the plan agent write the design and the tasks, then you approve them.</p><textarea id="request" aria-label="Feature request" placeholder="Feature request"></textarea>',
    [['Start the pipeline', 'primary', () => act({ kind: 'start', request: $('request').value }), 'flows start "<feature request>"']], 'Cancel');
}

function revise(need, on) {
  const what = on === 'specification' ? 'The research agent revises the specification with your feedback, then it asks you again.' : "The plan's tasks go, the design agent revises the design with your feedback, and the plan agent cuts the tasks again. Then it asks you again.";
  openDialog(`Send the ${on} back`, `<p class="dim">${what}</p><textarea id="feedback" aria-label="Your feedback" placeholder="Your feedback"></textarea>`,
    [['Send back', 'primary', () => act({ kind: 'revise', workflowId: need.workflowId, on, feedback: $('feedback').value }), `flows revise ${on} "<feedback>"`]], 'Cancel');
}

// The specification the research agent wrote, and the design next to it, as the pipeline recorded them
function files() {
  const spec = state.pipeline?.specification;
  if (!spec) return { spec: 'the specification in specs/', design: 'next to the specification' };
  return { spec: `<b>${esc(spec)}</b>`, design: `<b>${esc(spec.replace(/[^/]*$/, "design.md"))}</b>` };
}

function openNeed(need) {
  const titles = new Map([...state.ready, ...state.loops.map((l) => ({ id: l.task, title: l.title }))].map((t) => [t.id, t.title]));
  const { workflowId } = need;
  if (need.kind === 'approveSpecification') {
    openDialog('⚑ Approve the specification', `<p>The research agent wrote ${files().spec}, on your branch. Read it there.</p><p class="dim">Approve it and the design agent goes on, or send it back with feedback and the research agent revises it.</p>`,
      [['Send back…', 'you', () => revise(need, 'specification'), 'flows revise specification "<feedback>"'], ['Approve', 'primary', () => act({ kind: 'approveSpecification', workflowId }), 'flows approve specification']]);
  } else if (need.kind === 'approvePlan') {
    const list = need.tasks.map((t) => `<label><input type="checkbox" value="${esc(t)}" checked> ${esc(t)} <span class="dim">${esc(titles.get(t) ?? '')}</span></label>`).join('') || '<p class="dim">No task is marked ready.</p>';
    const tasks = () => [...$('dialog').querySelectorAll('input:checked')].map((i) => i.value);
    openDialog('⚑ Approve the plan', `<p>The design is ${files().design}, the tasks are in backlog/, on your branch. Dispatch picked the tasks that are ready and independent. Only the ones you approve get a loop.</p>${list}`,
      [['Send back…', 'you', () => revise(need, 'plan'), 'flows revise plan "<feedback>"'], ['Approve', 'primary', () => act({ kind: 'approvePlan', workflowId, tasks: tasks() }), 'flows approve plan']]);
  } else if (need.kind === 'decideMerge') {
    const problem = need.problem ? `<p class="problem">It didn't merge: ${esc(need.problem)}. Then decide again.</p>` : '';
    const left = need.notMerged.length ? `<p class="dim">Not in it: ${esc(need.notMerged.join('; '))}</p>` : '';
    const tests = need.testsPass ? 'The tests pass on it.' : '<b>The tests fail on it.</b>';
    // The lecturers' demo: with GITLAB_TOKEN, the reviewed branch shows as a merge request on GitLab
    const show = state.mergeRequests
      ? ['Create merge request', '', () => act({ kind: 'reviewMergeRequest', workflowId }), '']
      : ['Diff in IDE', '', () => act({ kind: 'reviewDiff', workflowId }), `git diff ${need.into}...${need.branch}`];
    openDialog('⚑ Merge?', `<p><b>${esc(need.branch)}</b> brings ${esc(need.tasks.join(', '))}, each merged in once its loop was done. ${tests}</p>${left}<p class="dim">The review agent says:</p><pre>${esc(need.verdict.join('\n'))}</pre>${problem}<p>Merge it into ${esc(need.into)}? ${esc(need.into)} is fast-forwarded to it, with the tasks' merge commits.</p>`,
      [show, ["Don't merge", '', () => act({ kind: 'decideMerge', workflowId, yes: false }), 'flows merge'], ['Merge', 'primary', () => act({ kind: 'decideMerge', workflowId, yes: true }), 'flows merge']]);
  } else if (need.kind === 'answer') {
    openDialog(`⚑ The judge in ${workflowId} asks`, `<p>${esc(need.question)}</p><textarea id="answer" aria-label="Your answer" placeholder="Your answer, the next run gets it"></textarea>`,
      [['Send', 'primary', () => act({ kind: 'answer', workflowId, text: $('answer').value }), `flows answer ${workflowId} "<answer>"`]]);
  } else {
    const stuck = need.kind === 'stuck';
    const hint = stuck ? "Temporal keeps retrying it. Often the agent isn't logged in: put its token in .devcontainer/.env, the worker restarts by itself. The whole output: flows logs." : `Details: flows status ${esc(workflowId)}, or open it in the Temporal UI on port 8233. flows cleanup stops the pipeline so you can start it again.`;
    openDialog(stuck ? `⚑ ${workflowId} is stuck` : `✗ ${workflowId} failed`, `<pre>${esc(need.reason)}</pre><p class="dim">${hint}</p>`,
      stuck ? [] : [['Delete it', 'you', () => act({ kind: 'delete', workflowId })]], 'Close');
  }
}

function pickTask() {
  const choices = state.ready.map((t, i) => `<label><input type="radio" name="task" value="${esc(t.id)}" ${i ? '' : 'checked'}> ${esc(t.id)} <span class="dim">${esc(t.title)}</span></label>`).join('');
  const task = () => $('dialog').querySelector('input[name=task]:checked')?.value;
  openDialog('Implement a task', `<p class="dim">A loop of its own, in a worktree on the branch agent/&lt;task&gt;.</p>${choices}`,
    [['One run', '', () => act({ kind: 'ralph', task: task(), runs: 1 }), 'flows ralph <task> --runs 1'], ['Loop until done', 'primary', () => act({ kind: 'ralph', task: task() }), 'flows ralph <task>']], 'Cancel');
}

async function openTask(id) {
  const res = await fetch(`/api/task?id=${encodeURIComponent(id)}`);
  const t = await res.json();
  if (!res.ok) return toast(t.message);
  const need = state.needs.find((n) => (n.kind === 'answer' && n.task === id) || ((n.kind === 'failed' || n.kind === 'stuck') && n.workflowId.endsWith(`-${id}`)));
  const buttons = [];
  if (need) buttons.push([ACTION[need.kind], 'you', () => openNeed(need)]);
  if (t.merge) {
    const show = t.mergeRequest ? ['Create merge request', '', () => act({ kind: 'mergeRequest', task: id })] : ['Diff in IDE', '', () => act({ kind: 'diff', task: id })];
    buttons.push(show, [`Merge into ${state.branch || 'your branch'}`, 'primary', () => act({ kind: 'mergeBranch', task: id })]);
  }
  if (t.discard) {
    const confirm = () => openDialog(`Throw away ${id}?`, `<p>Removes its worktree ${esc(t.worktree)} and deletes ${esc(t.branch)}. The next loop on the task starts fresh.</p>`, [['Throw away', 'primary', () => act({ kind: 'discard', task: id })]], "Don't");
    buttons.push(['Throw away', 'you', confirm]);
  }
  if (t.start) buttons.push(['One run', '', () => act({ kind: 'ralph', task: id, runs: 1 }), `flows ralph ${id} --runs 1`], ['Loop until done', 'run', () => act({ kind: 'ralph', task: id }), `flows ralph ${id}`]);
  openDialog(id, `<pre>${esc(t.content)}</pre>`, buttons, 'Close');
}

// ── the commands, on hover or focus ───────────────────────────────────────────────────────────────

function showTip(el) {
  const command = el.dataset.cmd, note = el.dataset.note;
  if (!command && !note) return;
  (el.closest('dialog') ?? document.body).append(tip); // a modal dialog is above everything else: its buttons' tip goes inside it
  tip.innerHTML = (note ? `<div class="note">${esc(note)}</div>` : '') + (command ? command.split('\n').map((c) => `<code>${esc(c)}</code>`).join('') : '');
  tip.hidden = false;
  el.setAttribute('aria-describedby', 'tip');
  const r = el.getBoundingClientRect(), t = tip.getBoundingClientRect();
  const below = r.bottom + 8 + t.height < innerHeight;
  tip.style.left = `${Math.min(Math.max(8, r.left + r.width / 2 - t.width / 2), innerWidth - t.width - 8)}px`;
  tip.style.top = `${below ? r.bottom + 8 : r.top - t.height - 8}px`;
}
function hideTip() {
  tip.hidden = true;
  document.body.append(tip);
}

// The page draws parts of itself again: the tip follows what is under the pointer now
let pointer;
function retip() {
  if (tip.hidden || !pointer) return;
  const el = document.elementFromPoint(...pointer)?.closest('[data-cmd], [data-note]');
  if (el) showTip(el);
  else hideTip();
}

// ── wiring: one listener per part of the page, so it works however often the part is drawn again ─────

document.querySelectorAll('[data-agent]').forEach((b) => b.addEventListener('click', () => b.dataset.agent !== state?.agent && act({ kind: 'agent', agent: b.dataset.agent })));
$('needs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-need]');
  if (b) openNeed(state.needs[b.dataset.need]);
});
const clickBox = (e) => {
  const el = e.target.closest('[data-box]');
  if (el) boxAction(state.boxes[el.dataset.box], Number(el.dataset.box))?.();
};
$('map').addEventListener('click', clickBox);
$('map').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    clickBox(e);
  }
});
$('loops').addEventListener('click', (e) => {
  const loop = e.target.closest('[data-loop]');
  if (loop) openTask(state.loops[loop.dataset.loop].task);
  if (e.target.closest('#implement')) pickTask();
});
for (const [on, off] of [['mouseover', 'mouseout'], ['focusin', 'focusout']]) {
  document.addEventListener(on, (e) => { const el = e.target.closest?.('[data-cmd], [data-note]'); if (el) showTip(el); });
  document.addEventListener(off, (e) => { if (e.target.closest?.('[data-cmd], [data-note]')) hideTip(); });
}
addEventListener('mousemove', (e) => (pointer = [e.clientX, e.clientY]));
addEventListener('scroll', hideTip, true);
addEventListener('resize', () => state && drawArcs());
document.addEventListener('visibilitychange', refresh);
refresh();
setInterval(refresh, 1500); // as often as the server reads the state, see REFRESH in index.ts

// The theme: System follows the OS, Dark and Light force one. The choice stays in this browser.
function setTheme(choice) {
  if (choice === 'system') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.dataset.theme = choice;
  document.querySelectorAll('[data-theme-choice]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.themeChoice === choice)));
  try { localStorage.setItem('flows-theme', choice); } catch { /* private window: the choice lasts until reload */ }
}
let savedTheme = 'system';
try { savedTheme = localStorage.getItem('flows-theme') || 'system'; } catch { /* no storage */ }
setTheme(savedTheme);
document.querySelectorAll('[data-theme-choice]').forEach((b) => b.addEventListener('click', () => setTheme(b.dataset.themeChoice)));
