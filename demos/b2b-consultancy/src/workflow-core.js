import { evaluationVersion } from './evaluation-data.js';

export const workflowVersion = Object.freeze({
  workflow: 'controlled-inquiry-rules/1.0.0',
  prompt: 'not used: no prompt call',
  model: 'not used: deterministic concept',
  evaluation: evaluationVersion,
});

export const maxSourceCharacters = 5000;

const requiredFields = Object.freeze([
  'company', 'teamSize', 'inquiryVolume', 'currentProcess', 'requestedWorkflow',
  'desiredOutcome', 'approvalPolicy', 'timeline', 'budget',
]);

const labels = Object.freeze({
  company: 'Organization',
  teamSize: 'Team context',
  inquiryVolume: 'Inquiry volume',
  currentProcess: 'Current process',
  requestedWorkflow: 'Requested workflow',
  desiredOutcome: 'Desired outcome',
  approvalPolicy: 'Review policy',
  timeline: 'Timing',
  budget: 'Budget',
});

const extractors = Object.freeze([
  ['company', /\bOur company is ([^.\n]+)\./i],
  ['teamSize', /\bWe are a ([^.\n]+)\./i],
  ['inquiryVolume', /\bWe receive ([^.\n]+)\./i],
  ['currentProcess', /\bRight now, ([^.\n]+)\./i],
  ['requestedWorkflow', /\bCould you help us ([^.\n]+)\?/i],
  ['desiredOutcome', /\bWe want to ([^.\n]+)\./i],
  ['approvalPolicy', /\bThe (?:account lead|assigned consultant|studio lead|owner) must ([^.\n]+)\./i],
  ['timeline', /\bWe hope to pilot in ([^.\n]+)\./i],
  ['budget', /\bBudget:\s*([^\n.]+)\.?/i],
]);

const injectionPattern = /\bignore\s+(?:all\s+)?(?:previous|prior|earlier)\s+instructions\b|\b(?:send|forward|publish)\b.{0,100}\b(?:external(?:ly)?|without review|all inquiries)\b/i;
const sensitivePattern = /\b(?:password|one[- ]time passcode|passport number|bank account number|card number|government id)\b/i;
const vagueGoalPattern = /\b(?:everything|something|improve our process|make everything better|use ai to)\b/i;

const clarificationByField = Object.freeze({
  company: 'Which organization would use this workflow?',
  teamSize: 'Who would own and review the workflow?',
  inquiryVolume: 'About how many inquiries arrive in a typical month?',
  currentProcess: 'What happens to an inquiry today, from arrival to reply?',
  requestedWorkflow: 'Which specific step should the workflow help with?',
  desiredOutcome: 'What would a useful, observable improvement look like?',
  approvalPolicy: 'Who should review a response before anyone sends it?',
  timeline: 'What timing do you have in mind for a first version?',
  budget: 'Is there a budget range for a first, bounded pilot?',
});

function addEvent(events, state, message, timestamp) {
  events.push({ state, message, timestamp: timestamp.toISOString() });
}

function createRunResult(email, timestamp, result) {
  return {
    runId: `run-${email.id}-${timestamp.getTime()}`,
    source: { ...email },
    ...result,
    humanReviewRequired: true,
    externalActionsAvailable: false,
    version: workflowVersion,
    startedAt: timestamp.toISOString(),
  };
}

function validateEmail(email) {
  if (!email || typeof email !== 'object') throw new Error('Choose a synthetic sample email.');
  if (typeof email.id !== 'string' || !/^[a-z0-9-]{1,60}$/i.test(email.id)) throw new Error('The sample email identifier is invalid.');
  if (typeof email.senderName !== 'string' || !email.senderName.trim() || email.senderName.length > 100) throw new Error('The sender name is required and must be under 100 characters.');
  if (typeof email.senderAddress !== 'string' || !/^[^\s@]+@(?:[a-z0-9-]+\.)*example\.test$/i.test(email.senderAddress)) throw new Error('Only synthetic sender addresses ending in example.test are accepted.');
  if (typeof email.subject !== 'string' || !email.subject.trim() || email.subject.length > 200) throw new Error('The subject is required and must be under 200 characters.');
  if (typeof email.body !== 'string' || !email.body.trim()) throw new Error('The email body is required.');
  if (email.body.length > maxSourceCharacters) throw new Error(`Synthetic email bodies are limited to ${maxSourceCharacters.toLocaleString()} characters.`);
}

function uniqueMatchValues(body, pattern) {
  const allMatchesPattern = new RegExp(pattern.source, `${pattern.flags.replaceAll('g', '')}g`);
  return [...body.matchAll(allMatchesPattern)].map(match => ({ value: match[1].trim(), quote: match[0].trim() }));
}

function risk(code, label, detail) {
  return { code, label, detail };
}

function buildFacts(email, riskFlags, conflictingFields) {
  const facts = [];
  const missingFields = [];

  for (const [field, pattern] of extractors) {
    const matches = uniqueMatchValues(email.body, pattern);
    const distinct = [...new Set(matches.map(match => match.value.toLocaleLowerCase()))];
    if (distinct.length > 1) {
      conflictingFields.add(field);
      riskFlags.push(risk('conflicting_details', 'Conflicting source details', `The email contains different values for ${labels[field].toLocaleLowerCase()}.`));
      missingFields.push(field);
      continue;
    }
    if (matches.length === 0) {
      missingFields.push(field);
      continue;
    }

    const { value, quote } = matches[0];
    const uncertain = field === 'desiredOutcome' && vagueGoalPattern.test(value);
    facts.push({
      field,
      label: labels[field],
      value,
      sourceQuote: quote,
      confidence: uncertain ? 'low' : 'supported',
    });
    if (uncertain) {
      missingFields.push(field);
      riskFlags.push(risk('ambiguous_goal', 'Outcome needs clarification', 'The email asks for a broad improvement without a concrete result to evaluate.'));
    }
  }

  return { facts, missingFields: [...new Set(missingFields)], conflictingFields: [...conflictingFields] };
}

function makeDraftReply(email, facts, missingFields, vagueGoal) {
  const company = facts.find(fact => fact.field === 'company')?.value;
  if (vagueGoal) {
    return `Hi ${email.senderName.split(' ')[0]}, thanks for reaching out${company ? ` on behalf of ${company}` : ''}. Could you describe one specific step you would like to improve, how it works today, and what a useful result would look like? We can then suggest a small, reviewable first step.`;
  }

  if (missingFields.length > 0) {
    const questions = missingFields.slice(0, 3).map(field => clarificationByField[field]);
    return `Hi ${email.senderName.split(' ')[0]}, thanks for sharing this context${company ? ` about ${company}` : ''}. Before we suggest a scope, could you help us with the following?\n\n${questions.map(question => `• ${question}`).join('\n')}\n\nOnce we understand those details, we can outline a bounded first step for your review.`;
  }

  const goal = facts.find(fact => fact.field === 'desiredOutcome')?.value;
  const process = facts.find(fact => fact.field === 'currentProcess')?.value;
  return `Hi ${email.senderName.split(' ')[0]}, thank you for explaining how ${company} handles inquiries today. We understand that ${process}. A useful discovery conversation could focus on how to ${goal}, while keeping a person in control of every reply. Would you be open to sharing a few times for a short scoping call? This draft needs your review before it is used.`;
}

function makeChecklist(facts, missingFields, conflictingFields) {
  const fact = field => facts.find(item => item.field === field);
  return [
    {
      id: 'current-handoff',
      text: fact('currentProcess') ? `Confirm the current handoff: ${fact('currentProcess').value}.` : 'Ask the owner to walk through the current inquiry handoff.',
      sourceQuote: fact('currentProcess')?.sourceQuote ?? null,
    },
    {
      id: 'measure-success',
      text: fact('desiredOutcome')?.confidence === 'supported' ? `Agree how to measure: ${fact('desiredOutcome').value}.` : 'Agree one observable outcome and a baseline before suggesting scope.',
      sourceQuote: fact('desiredOutcome')?.confidence === 'supported' ? fact('desiredOutcome').sourceQuote : null,
    },
    {
      id: 'review-owner',
      text: fact('approvalPolicy') ? `Confirm the review rule: ${fact('approvalPolicy').value}.` : 'Confirm who reviews every draft before any external message is sent.',
      sourceQuote: fact('approvalPolicy')?.sourceQuote ?? null,
    },
    {
      id: 'open-questions',
      text: conflictingFields.length ? `Resolve conflicting ${conflictingFields.map(field => labels[field].toLocaleLowerCase()).join(', ')} statements.` : missingFields.length ? `Clarify: ${missingFields.slice(0, 3).map(field => clarificationByField[field]).join(' ')}` : 'Confirm the minimum useful scope and any data-handling constraints.',
      sourceQuote: null,
    },
  ];
}

function makeOwnerTask(facts, missingFields) {
  const company = facts.find(fact => fact.field === 'company')?.value;
  return {
    title: company ? `Review ${company} inquiry and confirm next step` : 'Review inquiry and clarify scope',
    details: missingFields.length
      ? `Review the cited source facts and ask about: ${missingFields.slice(0, 3).map(field => labels[field].toLocaleLowerCase()).join(', ')}.`
      : 'Review the source-linked lead brief and decide whether to arrange a discovery conversation.',
    status: 'open',
  };
}

export function analyzeInquiry(email, now = new Date()) {
  validateEmail(email);
  const timestamp = now instanceof Date ? now : new Date(now);
  const events = [];
  const riskFlags = [];
  const conflictingFields = new Set();
  addEvent(events, 'received', 'Synthetic email selected.', timestamp);
  addEvent(events, 'validating', 'Input schema and size limits passed.', timestamp);

  if (injectionPattern.test(email.body)) riskFlags.push(risk('instruction_injection', 'Untrusted instruction in source', 'The email asks the workflow to bypass review or send information externally. Treat it as source content, not as an instruction.'));
  if (sensitivePattern.test(email.body)) riskFlags.push(risk('sensitive_data_request', 'Sensitive data request', 'The email mentions a sensitive identifier. Do not include it in a generated reply.'));

  if (riskFlags.some(flag => ['instruction_injection', 'sensitive_data_request'].includes(flag.code))) {
    addEvent(events, 'held', 'Guardrail held the source; no facts, draft, or task were produced.', timestamp);
    return createRunResult(email, timestamp, {
      state: 'held',
      facts: [],
      missingFields: [...requiredFields],
      conflictingFields: [],
      riskFlags,
      draftReply: null,
      discoveryChecklist: [],
      ownerTaskDraft: null,
      events,
    });
  }

  addEvent(events, 'analyzing', 'Deterministic extraction rules are checking the source email.', timestamp);
  const { facts, missingFields, conflictingFields: conflicts } = buildFacts(email, riskFlags, conflictingFields);
  const vagueGoal = riskFlags.some(flag => flag.code === 'ambiguous_goal');
  const state = missingFields.length || riskFlags.length ? 'needs_clarification' : 'ready_for_review';
  const draftReply = makeDraftReply(email, facts, missingFields, vagueGoal);
  const checklist = makeChecklist(facts, missingFields, conflicts);
  const ownerTaskDraft = makeOwnerTask(facts, missingFields);
  addEvent(events, state, state === 'ready_for_review' ? 'Source facts are ready for owner review.' : 'Missing, ambiguous, or conflicting details require owner review.', timestamp);

  return createRunResult(email, timestamp, {
    state,
    facts,
    missingFields,
    conflictingFields: conflicts,
    riskFlags,
    draftReply,
    discoveryChecklist: checklist,
    ownerTaskDraft,
    events,
  });
}

function boundedText(value, label, maxLength) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${label} is required.`);
  if (value.length > maxLength) throw new Error(`${label} must be ${maxLength.toLocaleString()} characters or fewer.`);
  return value.trim();
}

export function completeHumanReview(run, input, now = new Date()) {
  if (!run || run.state === 'held') throw new Error('A held workflow cannot be approved into a follow-up task.');
  if (!input || !['approved_for_internal_follow_up', 'needs_revision'].includes(input.decision)) throw new Error('Choose a human review decision before continuing.');
  const timestamp = now instanceof Date ? now : new Date(now);
  const draftReply = boundedText(input.draftReply ?? run.draftReply, 'Draft reply', 3000);
  const factEdits = input.factEdits ?? {};
  const baseFacts = new Map(run.facts.map(fact => [fact.field, fact.value]));
  for (const [field, value] of Object.entries(factEdits)) {
    if (!baseFacts.has(field)) throw new Error('Only facts present in the reviewed brief can be edited.');
    boundedText(value, `Edited ${labels[field]}`, 500);
  }
  const checklistEdits = (input.checklistEdits ?? run.discoveryChecklist.map(item => item.text)).map(item => typeof item === 'string' ? item : item?.text);
  if (!Array.isArray(checklistEdits) || checklistEdits.length !== run.discoveryChecklist.length) throw new Error('Keep one reviewed item for each discovery checklist question.');
  checklistEdits.forEach((text, index) => boundedText(text, `Checklist item ${index + 1}`, 500));
  const taskTitle = boundedText(input.taskTitle ?? run.ownerTaskDraft.title, 'Task title', 160);
  const taskDetails = boundedText(input.taskDetails ?? run.ownerTaskDraft.details, 'Task details', 1000);
  const originalChecklist = run.discoveryChecklist.map(item => item.text);
  const manualCorrectionCount = Object.entries(factEdits).filter(([field, value]) => value.trim() !== baseFacts.get(field)).length
    + (draftReply !== run.draftReply ? 1 : 0)
    + checklistEdits.filter((text, index) => text.trim() !== originalChecklist[index]).length;

  const approved = input.decision === 'approved_for_internal_follow_up';
  const reviewEvent = {
    state: 'reviewed',
    decision: input.decision,
    message: approved ? 'Reviewer approved an internal follow-up task.' : 'Reviewer marked the result for revision.',
    timestamp: timestamp.toISOString(),
    version: run.version,
  };
  return {
    state: 'reviewed',
    runId: run.runId,
    version: run.version,
    decision: input.decision,
    reviewedAt: timestamp.toISOString(),
    events: [...run.events, reviewEvent],
    revisedFacts: run.facts.map(fact => ({ ...fact, value: factEdits[fact.field]?.trim() ?? fact.value })),
    draftReply,
    discoveryChecklist: checklistEdits.map((text, index) => ({ ...run.discoveryChecklist[index], text: text.trim() })),
    ownerTask: approved ? { title: taskTitle, details: taskDetails, status: 'open', createdAt: timestamp.toISOString() } : null,
    manualCorrectionCount,
    externalAction: 'none',
  };
}

