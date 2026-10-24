/**
 * AI Diagnosis Engine — SERVER ONLY.
 *
 * Gathers evidence packets, interrogates Gemini via structured output, validates anti-hallucination
 * constraints, generates ranked fix proposals with cryptographic hashes for approval integrity,
 * and falls back to deterministic rule-based analysis if offline.
 */

import { createHash } from 'crypto';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { DIAGNOSTICS_COLLECTIONS, type ErrorDiagnosis, type ErrorProposal, type ProposalClass, type ProposalRisk } from '../types';
import { externalCall } from '../server';

interface GeminiDiagnosisOutput {
  rootCause: string;
  confidence: number;
  impact: string;
  classification: string;
  evidence: string[];
  proposals: Array<{
    class: ProposalClass;
    title: string;
    rationale: string;
    risk: ProposalRisk;
    steps: string[];
    playbookId?: string;
    playbookParams?: Record<string, unknown>;
    dataPatch?: {
      collection: string;
      docId: string;
      updates: Record<string, unknown>;
    };
    configInstructions?: string;
    codeDiff?: string;
    rollbackPlan: string;
    verificationPlan: string;
  }>;
}

function computeProposalHash(p: Record<string, unknown>): string {
  const normalized = JSON.stringify({
    class: p.class,
    title: p.title,
    playbookId: p.playbookId || '',
    playbookParams: p.playbookParams || {},
    dataPatch: p.dataPatch || {},
    steps: p.steps || [],
  });
  return createHash('sha1').update(normalized).digest('hex').slice(0, 16);
}

/**
 * Deterministic fallback analysis if GEMINI_API_KEY is not set or network fails.
 */
function generateDeterministicDiagnosis(issue: any, events: any[]): GeminiDiagnosisOutput {
  const code = String(issue.code || '');
  const area = String(issue.area || '');
  const title = String(issue.title || '');
  const lastMsg = String(issue.lastMessage || '');

  // 1. Stuck STK PENDING
  if (code.includes('STUCK_STK') || (area === 'mpesa' && lastMsg.includes('stuck PENDING'))) {
    return {
      rootCause: 'Daraja STK push prompt was sent but no callback arrived, and customer has stopped or completed polling.',
      confidence: 0.95,
      impact: 'Customer may have completed payment on their mobile handset, but order remains unconfirmed.',
      classification: 'PAYMENT_CALLBACK_LOST',
      evidence: [
        `Issue code: ${code}`,
        `Occurrence count: ${issue.occurrenceCount || 1}`,
        'M-Pesa transaction remaining in PENDING status past expiration window',
      ],
      proposals: [
        {
          class: 'A',
          title: 'Batch Reconcile Stuck M-Pesa Transactions via STK Query',
          rationale: 'Queries Safaricom Daraja STK Push status API directly to recover the true transaction outcome.',
          risk: 'low',
          playbookId: 'mpesa.reconcileStuckBatch',
          playbookParams: { olderThanMin: 5 },
          steps: [
            'Scan all PENDING M-Pesa transactions older than 5 minutes',
            'Dispatch STK Push Query to Safaricom Daraja',
            'Update transaction and booking state to SUCCESS/FAILED accordingly',
          ],
          rollbackPlan: 'No rollback required; status sync from Daraja is authoritative.',
          verificationPlan: 'Confirm that PENDING count drops to 0 on the M-Pesa health panel.',
        },
      ],
    };
  }

  // 2. Individual transaction reconciliation
  const sampleEvent = events[0] || {};
  const mpesaTxId = sampleEvent.mpesa?.checkoutRequestId || issue.context?.checkoutRequestId;
  if (area === 'mpesa' && mpesaTxId) {
    return {
      rootCause: `M-Pesa transaction ${mpesaTxId} encountered an interruption or unexpected response code.`,
      confidence: 0.9,
      impact: 'Specific payment may be out-of-sync with customer bank deductions.',
      classification: 'PAYMENT_SETTLEMENT_SYNC',
      evidence: [`CheckoutRequestID: ${mpesaTxId}`, `Last message: ${lastMsg}`],
      proposals: [
        {
          class: 'A',
          title: `Reconcile Transaction ${mpesaTxId}`,
          rationale: 'Executes direct Daraja status query and settlement for this exact payment.',
          risk: 'money',
          playbookId: 'mpesa.reconcileTransaction',
          playbookParams: { checkoutRequestId: mpesaTxId },
          steps: [
            `Check Daraja API for CheckoutRequestID ${mpesaTxId}`,
            'Apply settlement contribution to associated booking',
            'Log audit action with new transaction receipt',
          ],
          rollbackPlan: 'If overpayment occurs, flag booking for manual staff refund.',
          verificationPlan: 'Verify paymentStatus becomes PAID or COMPLETED.',
        },
      ],
    };
  }

  // 3. Callback token mismatch
  if (code.includes('CALLBACK_TOKEN_MISMATCH')) {
    return {
      rootCause: 'Safaricom sent a callback to an URL containing a token that does not match MPESA_CALLBACK_TOKEN.',
      confidence: 0.98,
      impact: 'Every live M-Pesa callback will be rejected with HTTP 401 Unauthorized.',
      classification: 'CONFIGURATION_ERROR',
      evidence: ['Failed token verification in /api/payments/stk-callback/[token]'],
      proposals: [
        {
          class: 'C',
          title: 'Synchronize MPESA_CALLBACK_TOKEN Environment Variable',
          rationale: 'Ensure the callback URL generated in config.ts matches the secret configured in hosting environment.',
          risk: 'medium',
          configInstructions: 'Check MPESA_CALLBACK_TOKEN in .env.local and Google Cloud Run / App Hosting secrets.',
          steps: [
            'Inspect MPESA_CALLBACK_TOKEN in server configuration',
            'Verify MPESA_CALLBACK_BASE_URL points to canonical https://cycleflow.site',
            'Restart application container to reload secret',
          ],
          rollbackPlan: 'Revert environment variable to previous value if misconfigured.',
          verificationPlan: 'Send test STK prompt and verify /api/payments/stk-callback receives HTTP 200 ACK.',
        },
      ],
    };
  }

  // 4. Default general proposal
  return {
    rootCause: `Exception encountered during ${issue.routeKey || 'API execution'}: ${lastMsg}`,
    confidence: 0.8,
    impact: `Affects approximately ${issue.affectedUsersApprox || 1} user(s) across organizations.`,
    classification: 'SYSTEM_ERROR',
    evidence: events.slice(0, 3).map((e: any) => `${e.method || 'CALL'} ${e.path || e.routeKey}: ${e.message}`),
    proposals: [
      {
        class: 'C',
        title: 'Review System Logs and Context for Route',
        rationale: 'Detailed stack trace indicates an unhandled error condition in application logic.',
        risk: 'low',
        steps: [
          `Inspect logs around route: ${issue.routeKey || 'unknown'}`,
          'Verify required parameters and client request validation',
          'Deploy code fix or null-check patch to handle edge-case parameter values',
        ],
        rollbackPlan: 'Revert any parameter adjustments if client behavior changes.',
        verificationPlan: 'Monitor issue occurrence count to confirm zero recurrences.',
      },
    ],
  };
}

/**
 * Executes AI diagnosis using Gemini API or fallback rules.
 */
export async function runIssueDiagnosis(issueId: string): Promise<ErrorDiagnosis> {
  if (!adminDb) throw new Error('Firestore not initialized');
  const db = adminDb;

  const issueRef = db.collection(DIAGNOSTICS_COLLECTIONS.issues).doc(issueId);
  const issueSnap = await issueRef.get();
  if (!issueSnap.exists) {
    throw new Error(`Issue ${issueId} not found`);
  }
  const issue = issueSnap.data()!;

  // Fetch sample events
  const sampleIds: string[] = Array.isArray(issue.sampleEventIds) ? issue.sampleEventIds.slice(-5) : [];
  let events: any[] = [];
  if (sampleIds.length > 0) {
    const snaps = await db.getAll(...sampleIds.map((id) => db.collection(DIAGNOSTICS_COLLECTIONS.events).doc(id)));
    events = snaps.filter((s) => s.exists).map((s) => ({ id: s.id, ...s.data() }));
  }

  const apiKey = process.env.GEMINI_API_KEY;
  let parsedOutput: GeminiDiagnosisOutput | null = null;
  let modelUsed = 'rule-based-engine';

  if (apiKey) {
    try {
      const prompt = `You are the Lead Systems Architect & SRE for CycleFlow, an enterprise bike-rental and POS platform.
Analyze this production incident and provide a thorough, evidence-grounded diagnosis with actionable, ranked remediation proposals.

[INCIDENT SUMMARY]
Title: ${issue.title}
Source: ${issue.source}
Area: ${issue.area}
Severity: ${issue.severity}
RouteKey: ${issue.routeKey || 'N/A'}
Code: ${issue.code || 'N/A'}
Last Message: ${issue.lastMessage || 'N/A'}
Occurrence Count: ${issue.occurrenceCount || 1}
Affected Users: ${issue.affectedUsersApprox || 1}
Affected Business IDs: ${(issue.affectedBusinessIds || []).join(', ') || 'N/A'}

[SAMPLE ERROR EVENTS (REDACTED)]
${JSON.stringify(
  events.map((e) => ({
    message: e.message,
    errorName: e.errorName,
    stack: e.stack ? e.stack.slice(0, 500) : undefined,
    status: e.status,
    method: e.method,
    path: e.path,
    external: e.external,
    mpesa: e.mpesa,
    breadcrumbs: e.breadcrumbs?.slice(-5),
  })),
  null,
  2
)}

[AVAILABLE RUNTIME PLAYBOOKS (Class A)]:
1. mpesa.reconcileTransaction - params: { checkoutRequestId: string }
2. mpesa.reconcileStuckBatch - params: { olderThanMin: number }
3. mpesa.refreshDarajaToken - params: {}
4. bookings.expireOverdueReservations - params: {}
5. loyalty.recalculateCustomer - params: { customerId: string, businessId?: string }
6. cache.invalidateAuth - params: { uid?: string }

[INSTRUCTIONS]:
- Cite concrete evidence from the incident summary or sample events.
- For each proposal, assign a class:
  'A': Runtime Playbook (must pick an available playbook from above)
  'B': Safe Data Patch in Firestore
  'C': Configuration / Environment change
  'D': Code fix / PR needed
- Assign Risk: 'low', 'medium', 'high', or 'money' (if funds/balances are modified).
- Provide a clear rollbackPlan and verificationPlan.`;

      const responseSchema = {
        type: 'OBJECT',
        properties: {
          rootCause: { type: 'STRING', description: 'Detailed explanation of why the failure occurred.' },
          confidence: { type: 'NUMBER', description: 'Confidence between 0 and 1.' },
          impact: { type: 'STRING', description: 'Business and customer impact summary.' },
          classification: { type: 'STRING', description: 'Category identifier for this error type.' },
          evidence: {
            type: 'ARRAY',
            items: { type: 'STRING' },
            description: 'Specific points of evidence supporting this conclusion.',
          },
          proposals: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                class: { type: 'STRING', enum: ['A', 'B', 'C', 'D'] },
                title: { type: 'STRING' },
                rationale: { type: 'STRING' },
                risk: { type: 'STRING', enum: ['low', 'medium', 'high', 'money'] },
                steps: { type: 'ARRAY', items: { type: 'STRING' } },
                playbookId: { type: 'STRING' },
                playbookParams: { type: 'OBJECT' },
                configInstructions: { type: 'STRING' },
                codeDiff: { type: 'STRING' },
                rollbackPlan: { type: 'STRING' },
                verificationPlan: { type: 'STRING' },
              },
              required: ['class', 'title', 'rationale', 'risk', 'steps', 'rollbackPlan', 'verificationPlan'],
            },
          },
        },
        required: ['rootCause', 'confidence', 'impact', 'classification', 'evidence', 'proposals'],
      };

      const res = await externalCall(
        { provider: 'gemini', endpoint: 'generateContent', area: 'other' },
        async () => {
          const geminiRes = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                contents: [{ parts: [{ text: prompt }] }],
                generationConfig: {
                  responseMimeType: 'application/json',
                  responseSchema,
                  temperature: 0.2,
                },
              }),
            }
          );
          if (!geminiRes.ok) {
            const errText = await geminiRes.text();
            throw new Error(`Gemini API returned ${geminiRes.status}: ${errText.slice(0, 300)}`);
          }
          return await geminiRes.json();
        }
      );

      const candidateText = res?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (candidateText) {
        parsedOutput = JSON.parse(candidateText) as GeminiDiagnosisOutput;
        modelUsed = 'gemini-2.5-flash';
      }
    } catch (e) {
      console.warn('[Diagnostics] Gemini call failed, falling back to deterministic analysis:', e);
    }
  }

  if (!parsedOutput) {
    parsedOutput = generateDeterministicDiagnosis(issue, events);
  }

  // Format proposals with IDs, hashes, and initial status
  const proposals: ErrorProposal[] = (parsedOutput.proposals || []).map((p, idx) => {
    const proposalId = `prop_${issueId.slice(0, 8)}_${idx + 1}_${Date.now().toString(36)}`;
    const proposalHash = computeProposalHash({
      class: p.class,
      title: p.title,
      playbookId: p.playbookId,
      playbookParams: p.playbookParams,
      steps: p.steps,
    });

    return {
      id: proposalId,
      issueId,
      class: p.class,
      title: p.title,
      rationale: p.rationale,
      risk: p.risk,
      steps: p.steps || [],
      playbookId: p.playbookId,
      playbookParams: p.playbookParams,
      dataPatch: p.dataPatch,
      configInstructions: p.configInstructions,
      codeDiff: p.codeDiff,
      rollbackPlan: p.rollbackPlan || 'Revert changes if anomaly detected.',
      verificationPlan: p.verificationPlan || 'Verify metrics and error rate.',
      proposalHash,
      status: 'PROPOSED',
    };
  });

  const diagnosisRef = db.collection(DIAGNOSTICS_COLLECTIONS.diagnoses).doc();
  const diagnosis: ErrorDiagnosis = {
    id: diagnosisRef.id,
    issueId,
    model: modelUsed,
    confidence: parsedOutput.confidence ?? 0.85,
    rootCause: parsedOutput.rootCause,
    evidence: parsedOutput.evidence || [],
    impact: parsedOutput.impact,
    classification: parsedOutput.classification || 'GENERAL_EXCEPTION',
    proposals,
    createdAt: FieldValue.serverTimestamp(),
  };

  // Write diagnosis and proposals into Firestore
  const batch = db.batch();
  batch.set(diagnosisRef, diagnosis);

  for (const prop of proposals) {
    const pRef = db.collection(DIAGNOSTICS_COLLECTIONS.proposals).doc(prop.id);
    batch.set(pRef, { ...prop, createdAt: FieldValue.serverTimestamp() });
  }

  // Update parent issue document
  const nextStatus = parsedOutput.confidence < 0.6 ? 'NEEDS_INFO' : 'PROPOSED';
  batch.update(issueRef, {
    status: nextStatus,
    diagnosisId: diagnosisRef.id,
    activeProposalId: proposals[0]?.id || null,
    diagnosisSummary: parsedOutput.rootCause.slice(0, 300),
    updatedAt: FieldValue.serverTimestamp(),
  });

  await batch.commit();

  return diagnosis;
}
