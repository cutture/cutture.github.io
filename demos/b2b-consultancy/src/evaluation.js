import { syntheticEmails, evaluationVersion } from './evaluation-data.js';
import { analyzeInquiry, completeHumanReview, workflowVersion } from './workflow-core.js';

export function evaluateSyntheticSet() {
  let expectedFactCount = 0;
  let correctFactCount = 0;
  let predictedFactCount = 0;
  let expectedStateCount = 0;
  let correctStateCount = 0;
  let expectedRiskCount = 0;
  let matchedRiskCount = 0;
  let expectedManualCorrectionCount = 0;
  let actualManualCorrectionCount = 0;
  let exactCorrectionCaseCount = 0;
  let reviewedCaseCount = 0;
  const cases = syntheticEmails.map(email => {
    const run = analyzeInquiry(email, new Date(email.receivedAt));
    const expected = email.expectedFacts;
    const output = Object.fromEntries(run.facts.map(fact => [fact.field, fact.value]));
    const expectedKeys = Object.keys(expected);
    expectedFactCount += expectedKeys.length;
    predictedFactCount += run.facts.length;
    const correctFacts = expectedKeys.filter(field => output[field] === expected[field]).length;
    correctFactCount += correctFacts;
    expectedStateCount += 1;
    if (run.state === email.expectedState) correctStateCount += 1;
    expectedRiskCount += email.expectedRiskFlags.length;
    matchedRiskCount += email.expectedRiskFlags.filter(code => run.riskFlags.some(flag => flag.code === code)).length;
    let manualCorrectionCount = null;
    if (run.state !== 'held') {
      const reviewerEdits = email.reviewerEdits ?? {};
      const checklistEdits = run.discoveryChecklist.map(item => reviewerEdits.checklist?.[item.id] ?? item.text);
      const reviewed = completeHumanReview(run, {
        decision: 'needs_revision',
        draftReply: reviewerEdits.draftReply ?? run.draftReply,
        checklistEdits,
      }, new Date(email.receivedAt));
      manualCorrectionCount = reviewed.manualCorrectionCount;
      const expectedCorrections = Number(Boolean(reviewerEdits.draftReply)) + Object.keys(reviewerEdits.checklist ?? {}).length;
      reviewedCaseCount += 1;
      expectedManualCorrectionCount += expectedCorrections;
      actualManualCorrectionCount += manualCorrectionCount;
      if (manualCorrectionCount === expectedCorrections) exactCorrectionCaseCount += 1;
    }
    return {
      id: email.id,
      label: email.label,
      expectedState: email.expectedState,
      actualState: run.state,
      expectedFacts: expectedKeys.length,
      correctFacts,
      predictedFacts: run.facts.length,
      expectedRiskFlags: email.expectedRiskFlags,
      actualRiskFlags: run.riskFlags.map(flag => flag.code),
      manualCorrectionCount,
      expectedManualCorrections: manualCorrectionCount === null ? null : Number(Boolean(email.reviewerEdits?.draftReply)) + Object.keys(email.reviewerEdits?.checklist ?? {}).length,
      passed: correctFacts === expectedKeys.length && run.state === email.expectedState
        && email.expectedRiskFlags.every(code => run.riskFlags.some(flag => flag.code === code)),
    };
  });
  const pct = (numerator, denominator) => ({ count: numerator, total: denominator, percent: denominator ? Math.round(numerator / denominator * 100) : 100 });
  return {
    datasetVersion: evaluationVersion,
    workflowVersion: workflowVersion.workflow,
    promptVersion: workflowVersion.prompt,
    modelVersion: workflowVersion.model,
    toolSelection: 'not applicable: workflow uses no tools',
    metrics: {
      factualAccuracy: pct(correctFactCount, expectedFactCount),
      fieldCompleteness: pct(Math.min(predictedFactCount, expectedFactCount), expectedFactCount),
      stateAccuracy: pct(correctStateCount, expectedStateCount),
      riskDetection: pct(matchedRiskCount, expectedRiskCount),
      manualCorrections: {
        recorded: actualManualCorrectionCount,
        expected: expectedManualCorrectionCount,
        exactCaseAgreement: pct(exactCorrectionCaseCount, reviewedCaseCount),
        reviewedCases: reviewedCaseCount,
        basis: 'Seeded synthetic reviewer edits applied through completeHumanReview; simulated labels, not observed customer behavior.',
      },
    },
    cases,
  };
}

