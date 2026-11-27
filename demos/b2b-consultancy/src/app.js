import { syntheticEmails, evaluationVersion } from './evaluation-data.js';
import { analyzeInquiry, completeHumanReview, workflowVersion } from './workflow-core.js';
import { evaluateSyntheticSet } from './evaluation.js';

const $ = selector => document.querySelector(selector);
const select = $('#scenario-select');
const scenarios = $('#scenario-list');
let selected = syntheticEmails[0];
let activeRun = null;
const stateLabel = state => ({ ready_for_review: 'Ready for review', needs_clarification: 'Needs clarification', held: 'Held safely', reviewed: 'Reviewed' })[state] ?? state;
const safe = value => String(value ?? '');

function renderSource() {
  $('#email-subject').textContent = selected.subject;
  $('#sender-name').textContent = selected.senderName;
  $('#sender-address').textContent = selected.senderAddress;
  $('#sender-avatar').textContent = selected.senderName.split(/\s+/).map(part => part[0]).slice(0, 2).join('').toUpperCase();
  $('#received-at').textContent = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(selected.receivedAt));
  $('#email-body').textContent = selected.body;
  $('#state-pill').textContent = 'Not run';
  $('#state-pill').removeAttribute('data-state');
  $('#run-status').textContent = 'No analysis run yet.';
  $('#decision-status').textContent = '';
  $('#review-area').hidden = true;
  activeRun = null;
}

function renderScenarios() {
  scenarios.replaceChildren();
  select.replaceChildren();
  for (const item of syntheticEmails) {
    const option = document.createElement('option'); option.value = item.id; option.textContent = item.label; select.append(option);
    const button = document.createElement('button'); button.type = 'button'; button.className = 'scenario-button'; button.setAttribute('aria-current', String(item.id === selected.id));
    const name = document.createElement('span'); name.textContent = item.label;
    const state = document.createElement('span'); state.className = 'scenario-state'; state.textContent = stateLabel(item.expectedState);
    button.append(name, state); button.addEventListener('click', () => choose(item)); scenarios.append(button);
  }
  select.value = selected.id;
}
function choose(item) { selected = item; renderScenarios(); renderSource(); }
select.addEventListener('change', () => choose(syntheticEmails.find(item => item.id === select.value)));

function fieldEditor(fact) {
  const wrapper = document.createElement('div'); wrapper.className = 'fact-card';
  const label = document.createElement('label'); const input = document.createElement('input'); const id = `fact-${fact.field}`;
  label.htmlFor = id; label.textContent = fact.label; input.id = id; input.value = fact.value; input.maxLength = 500; input.dataset.factField = fact.field;
  const quote = document.createElement('span'); quote.className = 'source'; quote.textContent = `Source: “${fact.sourceQuote}”`;
  const confidence = document.createElement('span'); confidence.className = 'confidence'; confidence.textContent = fact.confidence === 'supported' ? 'Source-supported' : 'Low confidence · verify';
  wrapper.append(label, input, quote, confidence); return wrapper;
}
function renderTrace(events) {
  const trace = $('#run-trace'); trace.replaceChildren();
  events.forEach(event => {
    const item = document.createElement('li'); const state = document.createElement('strong');
    const message = document.createElement('span'); const time = document.createElement('time');
    state.textContent = stateLabel(event.state); message.textContent = event.message;
    time.dateTime = event.timestamp; time.textContent = new Intl.DateTimeFormat('en-IN', { timeStyle: 'short' }).format(new Date(event.timestamp));
    item.append(state, message, time); trace.append(item);
  });
}
function renderRun(run) {
  activeRun = run;
  const pill = $('#state-pill'); pill.textContent = stateLabel(run.state); pill.dataset.state = run.state;
  $('#review-area').hidden = false;
  $('#run-status').textContent = `Run ${run.runId} · ${run.events.length} logged steps · workflow ${run.version.workflow}`;
  renderTrace(run.events);
  const risks = $('#risk-list'); risks.replaceChildren();
  for (const item of run.riskFlags) {
    const card = document.createElement('div'); card.className = `risk-card${run.state === 'held' ? ' held' : ''}`;
    const title = document.createElement('strong'); title.textContent = item.label;
    const detail = document.createElement('span'); detail.textContent = item.detail; card.append(title, detail); risks.append(card);
  }
  if (!run.riskFlags.length && run.state !== 'held') { const clean = document.createElement('p'); clean.className = 'help'; clean.textContent = 'No guardrail flags. Review source quotes before using any draft.'; risks.append(clean); }
  const facts = $('#facts'); facts.replaceChildren();
  if (run.facts.length) run.facts.forEach(fact => facts.append(fieldEditor(fact)));
  else { const empty = document.createElement('p'); empty.className = 'help'; empty.textContent = 'Held before extraction. No brief or task was created.'; facts.append(empty); }
  const missing = $('#missing-fields'); missing.replaceChildren();
  if (run.missingFields.length) run.missingFields.forEach(field => { const li = document.createElement('li'); li.textContent = field; missing.append(li); });
  else { const li = document.createElement('li'); li.textContent = 'No required fields are missing. Confirm the scope with the owner.'; missing.append(li); }
  const checklist = $('#checklist'); checklist.replaceChildren();
  run.discoveryChecklist.forEach(item => { const row = document.createElement('label'); row.className = 'check-item'; const checkbox = document.createElement('input'); checkbox.type = 'checkbox'; checkbox.checked = false; checkbox.setAttribute('aria-label', `Mark complete: ${item.text}`); const input = document.createElement('input'); input.value = item.text; input.maxLength = 500; input.dataset.checklist = 'true'; input.setAttribute('aria-label', 'Editable discovery checklist item'); row.append(checkbox, input); checklist.append(row); });
  $('#draft-reply').value = run.draftReply ?? '';
  $('#task-title').value = run.ownerTaskDraft?.title ?? '';
  $('#task-details').value = run.ownerTaskDraft?.details ?? '';
  const held = run.state === 'held'; $('#approve-task').disabled = held; $('#needs-revision').disabled = held;
}
$('#run-workflow').addEventListener('click', () => {
  try { renderRun(analyzeInquiry(selected, new Date())); $('#decision-status').textContent = ''; }
  catch (error) { $('#run-status').textContent = safe(error.message); }
});
function review(decision) {
  if (!activeRun) { $('#decision-status').textContent = 'Analyze a sample before recording a review.'; return; }
  try {
    const factEdits = Object.fromEntries([...document.querySelectorAll('[data-fact-field]')].map(input => [input.dataset.factField, input.value]));
    const checklistEdits = [...document.querySelectorAll('[data-checklist]')].map(input => input.value);
    const result = completeHumanReview(activeRun, { decision, factEdits, checklistEdits, draftReply: $('#draft-reply').value, taskTitle: $('#task-title').value || activeRun.ownerTaskDraft?.title, taskDetails: $('#task-details').value || activeRun.ownerTaskDraft?.details });
    const pill = $('#state-pill'); pill.textContent = stateLabel(result.state); pill.dataset.state = result.state;
    renderTrace(result.events);
    $('#decision-status').textContent = result.ownerTask ? `Internal task approved: “${result.ownerTask.title}”. ${result.manualCorrectionCount} manual correction(s) recorded. External action: none.` : `Review marked needs revision. ${result.manualCorrectionCount} manual correction(s) recorded. No task created; external action: none.`;
    $('#approve-task').disabled = true; $('#needs-revision').disabled = true;
  } catch (error) { $('#decision-status').textContent = error.message; }
}
$('#approve-task').addEventListener('click', () => review('approved_for_internal_follow_up'));
$('#needs-revision').addEventListener('click', () => review('needs_revision'));

function renderEvaluation() {
  const result = evaluateSyntheticSet(); const metrics = $('#metrics'); metrics.replaceChildren();
  const values = [
    ['Grounded facts', `${result.metrics.factualAccuracy.percent}%`, `${result.metrics.factualAccuracy.count}/${result.metrics.factualAccuracy.total} expected facts exact`],
    ['Field completeness', `${result.metrics.fieldCompleteness.percent}%`, `${result.metrics.fieldCompleteness.count}/${result.metrics.fieldCompleteness.total} fields present`],
    ['State accuracy', `${result.metrics.stateAccuracy.percent}%`, `${result.metrics.stateAccuracy.count}/${result.metrics.stateAccuracy.total} expected states`],
    ['Risk detection', `${result.metrics.riskDetection.percent}%`, `${result.metrics.riskDetection.count}/${result.metrics.riskDetection.total} seeded flags found`],
    ['Manual edits', `${result.metrics.manualCorrections.recorded}/${result.metrics.manualCorrections.expected}`, `${result.metrics.manualCorrections.exactCaseAgreement.percent}% case label agreement`],
  ];
  values.forEach(([label, value, detail]) => { const card = document.createElement('div'); card.className = 'metric'; const strong = document.createElement('strong'); strong.textContent = value; const title = document.createElement('span'); title.textContent = label; const note = document.createElement('span'); note.textContent = detail; card.append(strong, title, document.createElement('br'), note); metrics.append(card); });
  const body = $('#evaluation-cases'); body.replaceChildren();
  result.cases.forEach(item => { const row = document.createElement('tr'); const cells = [item.label, stateLabel(item.expectedState), stateLabel(item.actualState), `${item.correctFacts}/${item.expectedFacts}`, item.actualRiskFlags.join(', ') || 'none', item.passed ? 'PASS' : 'CHECK']; cells.forEach((value, index) => { const cell = document.createElement('td'); cell.textContent = value; if (index === 5) cell.className = item.passed ? 'pass' : 'fail'; row.append(cell); }); body.append(row); });
  $('#evaluation-note').textContent = `Dataset ${result.datasetVersion} · workflow ${result.workflowVersion} · ${result.toolSelection}. Manual corrections are seeded synthetic reviewer edits, not observed customer behavior. Evaluation does not send or store data.`;
}
$('#run-evaluation').addEventListener('click', renderEvaluation);
$('#queue-count').textContent = String(syntheticEmails.length).padStart(2, '0');
renderScenarios(); renderSource();

