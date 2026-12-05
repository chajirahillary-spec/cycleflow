/**
 * Cycleflow Digital Wallet Terms of Service — Versioned Registry (Pure module)
 *
 * All previous versions are preserved immutably so customer acceptances always
 * reference the exact historical text & obligations in force at consent time.
 *
 * Clauses marked with `requiresLegalReview: true` require review by a qualified
 * Kenyan legal practitioner before relying on them in production disputes.
 */

export type WalletTermsLegalReviewStatus =
  | 'DRAFT_PENDING_KENYAN_COUNSEL_REVIEW'
  | 'COUNSEL_REVIEWED';

export interface WalletTermsSection {
  id: string;
  heading: string;
  summary: string;
  body: string[];
  requiresLegalReview: boolean;
  legalReviewNote?: string;
}

export interface WalletTermsDocument {
  version: string;
  effectiveDate: string;
  legalReviewStatus: WalletTermsLegalReviewStatus;
  legalCounselNote?: string | null;
  title: string;
  subtitle: string;
  sections: WalletTermsSection[];
}

export const CURRENT_WALLET_TERMS_VERSION = '2026.11-v1';

const TERMS_2026_11_V1: WalletTermsDocument = {
  version: '2026.11-v1',
  effectiveDate: '2026-11-29',
  legalReviewStatus: 'DRAFT_PENDING_KENYAN_COUNSEL_REVIEW',
  title: 'Cycleflow Digital Wallet Terms of Service',
  subtitle:
    'Operational terms governing organization-specific prepaid rental credit deposits, usage, corrections, and dispute resolution on Cycleflow.',
  sections: [
    {
      id: 'nature-of-wallet',
      heading: 'A. Nature of the Digital Wallet',
      summary: 'Organization-locked prepaid bicycle rental credit — not a bank account.',
      requiresLegalReview: true,
      legalReviewNote:
        'Legal counsel must review prepaid rental credit classification under the Central Bank of Kenya National Payment System Act and Consumer Protection Act.',
      body: [
        'Cycleflow Digital Wallet is a digital record of prepaid rental credit issued specifically by the rental organization named on your deposit screen.',
        'Your Digital Wallet is not a bank account, savings account, deposit-taking facility, or general-purpose mobile money account. Funds deposited are paid directly to the named rental organization for prepaid bicycle rentals.',
        'Prepaid credit belongs solely to the originating rental organization and cannot be transferred to another Cycleflow organization.',
      ],
    },
    {
      id: 'deposits',
      heading: 'B. Deposits & M-Pesa Payment Verification',
      summary: 'Direct M-Pesa deposit to the organization with server-verified ledger posting.',
      requiresLegalReview: false,
      body: [
        'Deposits are initiated through an M-Pesa payment prompt sent to your phone. Before authorizing the prompt, verify that the organization name matches the rental station you intend to fund.',
        'Wallet credit is added only after Safaricom confirms the payment and Cycleflow verifies the transaction amount, merchant configuration, and unique M-Pesa receipt against your original deposit request.',
        'Deposits may remain in a pending state while verification is underway. Do not repeat a deposit request while an earlier prompt for the same transaction remains unresolved. Unmatched or delayed payments are logged for authorized reconciliation review.',
      ],
    },
    {
      id: 'wallet-usage',
      heading: 'C. Permitted Wallet Usage',
      summary: 'Eligible services within the issuing organization using your own verified account.',
      requiresLegalReview: false,
      body: [
        'Available wallet credit may be used to pay for eligible bicycle rentals and approved station charges offered by the issuing organization, subject to your verified available balance.',
        'Your wallet may only be accessed and spent by the authenticated customer account associated with it. You are responsible for safeguarding your login credentials and mobile device.',
        'Wallet credit cannot be reassigned, sold, or transferred to another customer or rental organization.',
      ],
    },
    {
      id: 'refunds-and-corrections',
      heading: 'D. Refunds, Corrections & Erroneous Transactions',
      summary: 'Distinction between ordinary cash-out requests, duplicate charges, errors, and statutory remedies.',
      requiresLegalReview: true,
      legalReviewNote:
        'Kenyan legal counsel must verify refund obligations, non-cashout restrictions, duplicate/failed M-Pesa reversal timelines, and mandatory statutory consumer rights under Kenyan law.',
      body: [
        'Routine Cash Withdrawals: Because prepaid rental credit is collected directly by the rental organization for future rentals, ordinary cash withdrawals via self-service are generally not supported once funds are settled, except where approved under the organization’s written refund policy or required by applicable Kenyan law.',
        'Duplicate Deposits, Failed Transactions & Verified Discrepancies: If a verified duplicate M-Pesa deposit, overpayment, billing error, or failed internal posting occurs, report it with your M-Pesa receipt reference. Verified errors are corrected either via an audited compensating ledger entry or an authorized refund arranged with the organization.',
        'Unauthorized Transactions & Consumer Rights: Nothing in these terms limits mandatory consumer rights, remedies for unauthorized transactions reported promptly, or legally required refunds under the laws of Kenya.',
      ],
    },
    {
      id: 'suspension',
      heading: 'E. Wallet Suspension & Operational Holds',
      summary: 'When deposits or spending may be paused and protection of remaining balances.',
      requiresLegalReview: true,
      legalReviewNote:
        'Legal counsel should confirm notice periods and customer remedies during temporary or extended operational holds.',
      body: [
        'Cycleflow or the issuing organization may temporarily suspend deposits, spending, or full wallet access in cases of suspected fraud, account security risks, unresolved payment discrepancies, organization suspension, essential platform maintenance, or legal/regulatory obligations.',
        'Suspension prevents new transactions but never erases or confiscates your verified ledger balance. Your prepaid balance remains recorded while any review is completed.',
      ],
    },
    {
      id: 'organization-closure',
      heading: 'F. Organization Closure or Departure from Cycleflow',
      summary: 'Preservation of records and settlement obligations for unused customer credit.',
      requiresLegalReview: true,
      legalReviewNote:
        'Legal counsel must review organization exit obligations, wind-down notice periods, and handling of unredeemed prepaid credit.',
      body: [
        'If a rental organization is deactivated or ceases operating on Cycleflow, customer prepaid credit does not automatically vanish.',
        'Cycleflow preserves ledger balances and transaction records while the organization administers an approved settlement, usage wind-down window, or refund process for verified remaining balances with affected customers.',
      ],
    },
    {
      id: 'transaction-records',
      heading: 'G. Transaction Records & Error Reporting',
      summary: 'Transparent customer history and discrepancy reporting.',
      requiresLegalReview: false,
      body: [
        'You can inspect your M-Pesa deposit statuses, rental deductions, adjustments, and M-Pesa receipt references directly in your Digital Wallet history.',
        'If you spot an unfamiliar debit or a verified M-Pesa receipt missing from your balance, contact the organization support desk promptly with your receipt code and date.',
      ],
    },
    {
      id: 'privacy',
      heading: 'H. Privacy & Personal Data',
      summary: 'Aligned with Cycleflow Privacy Policy and Data Protection Act obligations.',
      requiresLegalReview: true,
      legalReviewNote:
        'Counsel should verify alignment of financial retention and KYC identifier handling with the Kenya Data Protection Act, 2019.',
      body: [
        'Personal data collected during wallet deposits and rental checkout (such as your name, phone number, organization association, and transaction records) is processed in accordance with the Cycleflow Privacy Policy (/privacy) and applicable Kenyan data protection law.',
      ],
    },
    {
      id: 'disputes-and-support',
      heading: 'I. Disputes & Customer Support',
      summary: 'Direct escalation to your rental organization support channel.',
      requiresLegalReview: true,
      legalReviewNote:
        'Legal counsel should review dispute resolution timelines and statutory escalation disclosures.',
      body: [
        'For deposit delays, disputed rental debits, or adjustment inquiries, first contact the rental organization’s configured customer support phone or email shown inside your organization portal.',
        'Unresolved M-Pesa discrepancies and wallet reconciliation exceptions remain auditable for authorized review.',
      ],
    },
    {
      id: 'changes-to-terms',
      heading: 'J. Changes to These Terms',
      summary: 'Versioned updates without altering historical acceptances.',
      requiresLegalReview: false,
      body: [
        'Each material revision receives a new version identifier (e.g., 2026.11-v1). Previously accepted versions remain preserved permanently.',
        'When material changes take effect, Cycleflow will prompt you to review and accept the updated version before initiating subsequent wallet deposits or transactions.',
      ],
    },
  ],
};

export const WALLET_TERMS_REGISTRY: Record<string, WalletTermsDocument> = {
  [TERMS_2026_11_V1.version]: TERMS_2026_11_V1,
};

export function getWalletTermsDocument(version?: string | null): WalletTermsDocument {
  const v = (version || '').trim();
  if (v && WALLET_TERMS_REGISTRY[v]) return WALLET_TERMS_REGISTRY[v];
  return TERMS_2026_11_V1;
}

const SAFE_VERSION_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{1,39}$/;

export function isValidWalletTermsVersion(version: string): boolean {
  const trimmed = String(version || '').trim();
  return SAFE_VERSION_RE.test(trimmed) && !trimmed.includes('..');
}

export function sanitizeWalletTermsVersion(version: string): string {
  return String(version || '')
    .trim()
    .replace(/[^A-Za-z0-9._-]/g, '-');
}

export function suggestNextWalletTermsVersion(
  currentVersion: string,
  existingVersions: string[] = []
): string {
  const existing = new Set(existingVersions.map((v) => String(v || '').trim()).filter(Boolean));
  const base = String(currentVersion || CURRENT_WALLET_TERMS_VERSION).trim() || CURRENT_WALLET_TERMS_VERSION;

  const match = base.match(/^(.*?)(\d+)$/);
  let prefix = base.endsWith('-') ? base : `${base}-v`;
  let num = 2;
  if (match) {
    prefix = match[1];
    num = Number(match[2]) + 1;
  }

  for (let i = 0; i < 500; i++) {
    const candidate = `${prefix}${num + i}`;
    if (isValidWalletTermsVersion(candidate) && !existing.has(candidate)) {
      return candidate;
    }
  }
  return `${CURRENT_WALLET_TERMS_VERSION}-${Date.now().toString(36)}`;
}

function slugifySectionId(text: string, index: number): string {
  const slug = String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return slug || `section-${index + 1}`;
}

export interface WalletTermsValidationResult {
  ok: true;
  document: WalletTermsDocument;
}

export interface WalletTermsValidationError {
  ok: false;
  error: string;
}

export function validateAndNormalizeWalletTermsInput(
  raw: unknown,
  fallbackVersion?: string
): WalletTermsValidationResult | WalletTermsValidationError {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Terms of service payload must be a JSON object.' };
  }
  const obj = raw as Record<string, unknown>;

  const version = String(obj.version || fallbackVersion || '').trim();
  if (!isValidWalletTermsVersion(version)) {
    return {
      ok: false,
      error:
        'Version identifier must be 2–40 characters using only letters, numbers, dots, underscores, or hyphens (for example: 2026.11-v2).',
    };
  }

  const effectiveDate = String(obj.effectiveDate || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate)) {
    return { ok: false, error: 'Effective date must be formatted as YYYY-MM-DD.' };
  }

  const title = String(obj.title || '').trim();
  if (title.length < 3 || title.length > 160) {
    return { ok: false, error: 'Title must be between 3 and 160 characters.' };
  }

  const subtitle = String(obj.subtitle || '').trim();
  if (subtitle.length > 400) {
    return { ok: false, error: 'Subtitle must not exceed 400 characters.' };
  }

  const rawStatus = String(obj.legalReviewStatus || 'DRAFT_PENDING_KENYAN_COUNSEL_REVIEW').trim();
  const legalReviewStatus: WalletTermsLegalReviewStatus =
    rawStatus === 'COUNSEL_REVIEWED' ? 'COUNSEL_REVIEWED' : 'DRAFT_PENDING_KENYAN_COUNSEL_REVIEW';

  const legalCounselNote =
    typeof obj.legalCounselNote === 'string' && obj.legalCounselNote.trim()
      ? obj.legalCounselNote.trim().slice(0, 400)
      : null;

  if (!Array.isArray(obj.sections) || obj.sections.length === 0) {
    return { ok: false, error: 'Terms of service must include at least one section.' };
  }
  if (obj.sections.length > 25) {
    return { ok: false, error: 'Terms of service may contain at most 25 sections.' };
  }

  const seenIds = new Set<string>();
  const sections: WalletTermsSection[] = [];

  for (let i = 0; i < obj.sections.length; i++) {
    const sec = obj.sections[i] as Record<string, unknown> | null;
    if (!sec || typeof sec !== 'object') {
      return { ok: false, error: `Section ${i + 1} is invalid.` };
    }

    const heading = String(sec.heading || '').trim();
    if (heading.length < 2 || heading.length > 140) {
      return { ok: false, error: `Section ${i + 1} heading must be between 2 and 140 characters.` };
    }

    const summary = String(sec.summary || '').trim().slice(0, 260);
    const rawBody = Array.isArray(sec.body)
      ? sec.body.map((p) => String(p || '').trim())
      : typeof sec.body === 'string'
      ? sec.body.split(/\n{2,}/).map((p) => p.trim())
      : [];

    const body = rawBody.filter((p) => p.length > 0).map((p) => p.slice(0, 3000));
    if (body.length === 0) {
      return { ok: false, error: `Section "${heading}" must include at least one body paragraph.` };
    }
    if (body.length > 20) {
      return { ok: false, error: `Section "${heading}" may contain at most 20 paragraphs.` };
    }

    let secId = slugifySectionId(String(sec.id || heading), i);
    if (seenIds.has(secId)) secId = `${secId}-${i + 1}`;
    seenIds.add(secId);

    const requiresLegalReview = Boolean(sec.requiresLegalReview);
    const legalReviewNote =
      typeof sec.legalReviewNote === 'string' && sec.legalReviewNote.trim()
        ? sec.legalReviewNote.trim().slice(0, 500)
        : undefined;

    sections.push({
      id: secId,
      heading,
      summary: summary || body[0].slice(0, 140),
      body,
      requiresLegalReview,
      ...(legalReviewNote ? { legalReviewNote } : {}),
    });
  }

  return {
    ok: true,
    document: {
      version,
      effectiveDate,
      legalReviewStatus,
      ...(legalCounselNote ? { legalCounselNote } : {}),
      title,
      subtitle,
      sections,
    },
  };
}
