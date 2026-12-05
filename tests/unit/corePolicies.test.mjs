import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  MPESA_RECEIPT_REGEX,
  normalizeMpesaReceipt,
  isRealMpesaReceipt,
  sanitizeMpesaReceipt,
  extractPaymentReceipt,
  hasMpesaEvidence,
  getMpesaReceiptUiState,
} from '../../src/lib/mpesa/receipt.ts';

import {
  extractCallbackTokenFromUrl,
  matchCallbackToken,
} from '../../src/lib/mpesa/callbackToken.ts';

import {
  GROUP_CHECKOUT_PERMISSIONS,
  DEFAULT_ROLE_PERMISSIONS,
  checkMemberPermission,
  applyPermissionToggle,
  applyPermissionGroupToggle,
} from '../../src/lib/permissions.ts';

import {
  isDisallowedImageHost,
  isAllowedFirebaseImageUrl,
  sanitizeCmsImageUrl,
  findDisallowedImageUrl,
  collectDisallowedImageUrls,
  stripDisallowedImageUrls,
  stripListedImageUrls,
  isHeroEligibleMedia,
  computeScrimIntensity,
  resolveBanner,
  resolveHeroSlides,
} from '../../src/lib/cms/imagePolicy.ts';

import {
  parseEventStartDate,
  buildEventIcs,
} from '../../src/lib/events/ics.ts';

import {
  DEFAULT_FIREBASE_PROJECT_ID,
  DEFAULT_FIREBASE_STORAGE_BUCKET,
  normalizeStorageBucketName,
  resolveFirebaseProjectId,
  resolveFirebaseStorageBucket,
  buildFirebaseDownloadUrl,
} from '../../src/lib/firebase/storageConfig.ts';

describe('M-Pesa receipt normalization & synthetic blocking', () => {
  it('accepts genuine 10-character alphanumeric Safaricom receipts and normalizes case/whitespace', () => {
    assert.equal(MPESA_RECEIPT_REGEX.test('SJK81A2B3C'), true);
    assert.equal(normalizeMpesaReceipt('sjk81a2b3c'), 'SJK81A2B3C');
    assert.equal(normalizeMpesaReceipt('  tkl9 2b4c5d  '), 'TKL92B4C5D');
  });

  it('rejects synthetic prefixes and placeholder literals', () => {
    for (const fake of [
      'MP-123456',
      'mp-abcdefg',
      'BK-9876543',
      'SW-1122334',
      'POS-000123',
      'TEMP-99999',
      'CONFIRMED',
      'pending',
      'receiptPending',
      'N/A',
      'none',
      'null',
      'undefined',
      '',
      'SHORT123',
      'TOOLONG12345',
      null,
      1234567890,
    ]) {
      assert.equal(normalizeMpesaReceipt(fake), null, `Expected null for ${String(fake)}`);
    }
  });

  it('rejects receipts equal to a fallback bookingCode while keeping distinct genuine receipts', () => {
    assert.equal(isRealMpesaReceipt('EGRT123456', 'egrt123456'), false);
    assert.equal(sanitizeMpesaReceipt('EGRT123456', 'EGRT123456'), null);
    assert.equal(isRealMpesaReceipt('UAB98C76D5', 'EGRT123456'), true);
    assert.equal(sanitizeMpesaReceipt(' uab98c76d5 ', 'EGRT123456'), 'UAB98C76D5');
  });
});

describe('Group Check-Out & Collateral RBAC', () => {
  it('defines all five Group Check-Out & Collateral permissions and grants them to owner', () => {
    assert.deepEqual(GROUP_CHECKOUT_PERMISSIONS, [
      'GROUP_CHECKOUT_VIEW',
      'GROUP_CHECKOUT_DISPATCH',
      'GROUP_CHECKOUT_RETURN',
      'RELEASE_COLLATERAL',
      'GROUP_CHECKOUT_REPORT_LOST',
    ]);

    for (const perm of GROUP_CHECKOUT_PERMISSIONS) {
      assert.equal(
        DEFAULT_ROLE_PERMISSIONS.owner.includes(perm),
        true,
        `Owner should include ${perm}`
      );
    }
  });

  it('restricts staff defaults to least-privilege and enforces custom overrides via checkMemberPermission', () => {
    assert.equal(DEFAULT_ROLE_PERMISSIONS.staff.includes('VIEW_DASHBOARD'), true);
    assert.equal(DEFAULT_ROLE_PERMISSIONS.staff.includes('VIEW_BOOKINGS'), true);
    assert.equal(DEFAULT_ROLE_PERMISSIONS.staff.includes('GROUP_CHECKOUT_VIEW'), false);
    assert.equal(DEFAULT_ROLE_PERMISSIONS.staff.includes('RELEASE_COLLATERAL'), false);
    assert.equal(DEFAULT_ROLE_PERMISSIONS.staff.includes('GROUP_CHECKOUT_DISPATCH'), false);
    assert.equal(DEFAULT_ROLE_PERMISSIONS.staff.includes('GROUP_CHECKOUT_RETURN'), false);
    assert.equal(DEFAULT_ROLE_PERMISSIONS.staff.includes('GROUP_CHECKOUT_REPORT_LOST'), false);

    assert.equal(checkMemberPermission({ role: 'owner' }, 'GROUP_CHECKOUT_REPORT_LOST'), true);

    assert.equal(
      checkMemberPermission(
        { role: 'staff', useCustomPermissions: false },
        'GROUP_CHECKOUT_DISPATCH'
      ),
      false
    );

    assert.equal(
      checkMemberPermission(
        {
          role: 'staff',
          useCustomPermissions: true,
          customPermissions: ['VIEW_BOOKINGS', 'GROUP_CHECKOUT_VIEW', 'GROUP_CHECKOUT_RETURN'],
        },
        'GROUP_CHECKOUT_RETURN'
      ),
      true
    );

    assert.equal(
      checkMemberPermission(
        {
          role: 'staff',
          useCustomPermissions: true,
          customPermissions: ['VIEW_BOOKINGS'],
        },
        'RELEASE_COLLATERAL'
      ),
      false
    );
  });

  it('enforces transitive prerequisites when toggling Group Check-Out & Collateral permissions', () => {
    const enabled = applyPermissionToggle([], 'RELEASE_COLLATERAL', true);
    assert.equal(enabled.enabled, true);
    assert.equal(enabled.permissions.includes('RELEASE_COLLATERAL'), true);
    assert.equal(enabled.permissions.includes('GROUP_CHECKOUT_RETURN'), true);
    assert.equal(enabled.permissions.includes('GROUP_CHECKOUT_VIEW'), true);
    assert.equal(enabled.permissions.includes('VIEW_BOOKINGS'), true);

    const disabled = applyPermissionToggle(
      [
        'VIEW_BOOKINGS',
        'CREATE_BOOKING',
        'GROUP_CHECKOUT_VIEW',
        'GROUP_CHECKOUT_DISPATCH',
        'GROUP_CHECKOUT_RETURN',
        'RELEASE_COLLATERAL',
        'GROUP_CHECKOUT_REPORT_LOST',
      ],
      'GROUP_CHECKOUT_VIEW',
      false
    );
    assert.equal(disabled.enabled, false);
    for (const perm of GROUP_CHECKOUT_PERMISSIONS) {
      assert.equal(disabled.permissions.includes(perm), false);
    }
    assert.equal(disabled.permissions.includes('VIEW_BOOKINGS'), true);

    const groupAll = applyPermissionGroupToggle([], GROUP_CHECKOUT_PERMISSIONS, true);
    assert.equal(groupAll.permissions.includes('CREATE_BOOKING'), true);
    assert.equal(groupAll.permissions.includes('VIEW_BOOKINGS'), true);
    for (const perm of GROUP_CHECKOUT_PERMISSIONS) {
      assert.equal(groupAll.permissions.includes(perm), true);
    }
  });
});

describe('CMS image policy & adaptive hero scrim resolution', () => {
  const validFirebaseUrl =
    'https://firebasestorage.googleapis.com/v0/b/swift-pedals.appspot.com/o/egerton%2Fhero-1.webp?alt=media';
  const aiUrl = 'https://lh3.googleusercontent.com/aida-public/fake-generated-bike';
  const unsplashUrl = 'https://images.unsplash.com/photo-1517649763962-0c623066013b';

  it('blocks disallowed AI/Unsplash URLs and allows Firebase Storage & local static URLs', () => {
    assert.equal(isDisallowedImageHost(aiUrl), true);
    assert.equal(isDisallowedImageHost(unsplashUrl), true);
    assert.equal(isDisallowedImageHost(validFirebaseUrl), false);
    assert.equal(isAllowedFirebaseImageUrl(validFirebaseUrl), true);

    assert.equal(sanitizeCmsImageUrl(aiUrl), '');
    assert.equal(sanitizeCmsImageUrl(unsplashUrl), '');
    assert.equal(sanitizeCmsImageUrl('javascript:alert(1)'), '');
    assert.equal(sanitizeCmsImageUrl(validFirebaseUrl), validFirebaseUrl);
    assert.equal(sanitizeCmsImageUrl('/images/branding/crest.svg'), '/images/branding/crest.svg');
  });

  it('checks hero banner eligibility by URL host, published flag, resolution, and landscape aspect ratio', () => {
    assert.equal(
      isHeroEligibleMedia({
        id: 'ok',
        title: 'Gate Ride',
        caption: '',
        category: 'Campus',
        imageUrl: validFirebaseUrl,
        order: 1,
        isPublished: true,
        width: 1600,
        height: 900,
      }),
      true
    );

    assert.equal(
      isHeroEligibleMedia({
        id: 'portrait',
        title: 'Portrait',
        caption: '',
        category: 'Campus',
        imageUrl: validFirebaseUrl,
        order: 1,
        isPublished: true,
        width: 700,
        height: 1200,
      }),
      false
    );

    assert.equal(
      isHeroEligibleMedia({
        id: 'small',
        title: 'Thumbnail',
        caption: '',
        category: 'Campus',
        imageUrl: validFirebaseUrl,
        order: 1,
        isPublished: true,
        width: 480,
        height: 320,
      }),
      false
    );

    assert.equal(
      isHeroEligibleMedia({
        id: 'ai',
        title: 'AI',
        caption: '',
        category: 'Campus',
        imageUrl: aiUrl,
        order: 1,
        isPublished: true,
        width: 1920,
        height: 1080,
      }),
      false
    );
  });

  it('adapts scrim opacity based on image luminance and explicit contrast mode', () => {
    const darkAuto = computeScrimIntensity({ luminance: 0.1, contrastMode: 'auto' });
    const brightAuto = computeScrimIntensity({ luminance: 0.9, contrastMode: 'auto' });
    const forcedHigh = computeScrimIntensity({ luminance: 0.1, contrastMode: 'high' });

    assert.ok(brightAuto.topOpacity > darkAuto.topOpacity);
    assert.ok(brightAuto.bottomOpacity >= darkAuto.bottomOpacity);
    assert.equal(forcedHigh.topOpacity, brightAuto.topOpacity);
    assert.match(forcedHigh.gradientStyle, /^linear-gradient\(/);
  });

  it('resolves banners and carousel slides cleanly from Firebase Gallery while stripping disallowed URLs', () => {
    const galleryItems = [
      {
        id: 'g-hero',
        title: 'Morning Peloton at Njoro',
        altText: 'Students riding green cruisers across Egerton campus',
        caption: 'Sunrise Campus Loop',
        category: 'Campus Rides',
        imageUrl: validFirebaseUrl,
        order: 1,
        isPublished: true,
        width: 1600,
        height: 900,
        luminance: 0.72,
        focalPoint: 'center 35%',
        placements: ['home_hero', 'about_hero'],
      },
    ];

    const resolved = resolveBanner({
      directImageUrl: aiUrl,
      placement: 'about_hero',
      galleryItems,
    });
    assert.ok(resolved);
    assert.equal(resolved.url, validFirebaseUrl);
    assert.equal(resolved.fromGallery, true);
    assert.equal(resolved.focalPoint, 'center 35%');

    const slides = resolveHeroSlides({
      explicitSlides: [
        { id: 'bad', image: unsplashUrl, title: 'Unsplash Slide' },
      ],
      placement: 'home_hero',
      galleryItems,
      defaultTitle: 'Default Title',
      defaultSubtitle: 'Default Sub',
    });
    assert.equal(slides.length, 1);
    assert.equal(slides[0].image, validFirebaseUrl);
    assert.equal(slides[0].title, 'Morning Peloton at Njoro');
  });
});

describe('Events .ics calendar generator', () => {
  it('parses Nairobi EAT (UTC+3) date and time into UTC timestamps and builds valid RFC 5545 output', () => {
    const dt = parseEventStartDate('October 18, 2026', '07:00 AM');
    assert.equal(dt.toISOString(), '2026-10-18T04:00:00.000Z');

    const ics = buildEventIcs({
      id: 'evt-njoro-loop',
      title: 'Njoro Sunrise Loop, 2026',
      description: 'Bring water; meet early\nHelmets included',
      date: 'October 18, 2026',
      time: '07:00 AM',
      location: 'Gate A, Egerton University',
      durationHours: 2,
    });

    assert.ok(ics.includes('\r\n'));
    assert.ok(ics.includes('BEGIN:VCALENDAR'));
    assert.ok(ics.includes('BEGIN:VEVENT'));
    assert.ok(ics.includes('DTSTART:20261018T040000Z'));
    assert.ok(ics.includes('DTEND:20261018T060000Z'));
    assert.ok(ics.includes('SUMMARY:Njoro Sunrise Loop\\, 2026'));
    assert.ok(ics.includes('DESCRIPTION:Bring water\\; meet early\\nHelmets included'));
    assert.ok(ics.includes('END:VEVENT'));
    assert.ok(ics.includes('END:VCALENDAR'));
  });
});

describe('M-Pesa receipt extraction, mixed-payment classification & UI state', () => {
  it('scans all candidate fields and contributions instead of short-circuiting on MP- placeholders', () => {
    const res = extractPaymentReceipt({
      bookingCode: 'BK-9012',
      mpesaReceiptNumber: 'MP-XYZ123',
      paymentReference: 'CSH-9012',
      transactionCode: 'ujr730dtpw',
    });
    assert.equal(res.genuineMpesaReceipt, 'UJR730DTPW');
    assert.equal(res.nonMpesaRef, 'CSH-9012');

    const fromContrib = extractPaymentReceipt({
      bookingCode: 'BK-9013',
      paymentReference: 'MP-OLD',
      paymentContributions: [
        { method: 'cash', reference: 'CSH-111' },
        { method: 'mpesa', reference: 'UJR821ABCD' },
      ],
    });
    assert.equal(fromContrib.genuineMpesaReceipt, 'UJR821ABCD');
    assert.equal(fromContrib.nonMpesaRef, 'CSH-111');
  });

  it('distinguishes Cash+Loyalty mixed payments from real M-Pesa payments in hasMpesaEvidence', () => {
    assert.equal(
      hasMpesaEvidence({
        paymentMethod: 'mixed',
        paymentStatus: 'PAID',
        paymentReference: 'CSH-A1B2',
        paymentContributions: [],
      }),
      false
    );

    assert.equal(
      hasMpesaEvidence({
        paymentMethod: 'mixed',
        paymentStatus: 'PAID',
        mpesaCheckoutRequestId: 'ws_CO_11112026120000001',
      }),
      true
    );

    assert.equal(
      hasMpesaEvidence({
        paymentMethod: 'mixed',
        paymentStatus: 'PAID',
        paymentContributions: [{ method: 'mpesa', reference: 'Receipt pending' }],
      }),
      true
    );
  });

  it('classifies UI states across genuine, active pending_callback, historical missing, and non-M-Pesa refs', () => {
    const now = Date.UTC(2026, 10, 11, 15, 0, 0);

    assert.deepEqual(
      getMpesaReceiptUiState(
        {
          paymentStatus: 'PAID',
          paymentMethod: 'mpesa',
          mpesaReceiptNumber: 'UJR730DTPW',
        },
        now
      ),
      { kind: 'genuine', receipt: 'UJR730DTPW' }
    );

    // Recent STK settlement within 30m -> pending_callback
    assert.deepEqual(
      getMpesaReceiptUiState(
        {
          paymentStatus: 'PAID',
          paymentMethod: 'mpesa',
          mpesaCheckoutRequestId: 'ws_CO_recent',
          mpesaReceiptPending: true,
          paymentConfirmedAt: now - 5 * 60 * 1000,
        },
        now
      ),
      { kind: 'pending_callback' }
    );

    // Older STK settlement (>30m) or pre-STK desk booking without checkoutId -> missing_historical
    assert.deepEqual(
      getMpesaReceiptUiState(
        {
          paymentStatus: 'PAID',
          paymentMethod: 'mpesa',
          mpesaCheckoutRequestId: 'ws_CO_old',
          mpesaReceiptPending: true,
          paymentConfirmedAt: now - 45 * 60 * 1000,
        },
        now
      ),
      { kind: 'missing_historical' }
    );

    assert.deepEqual(
      getMpesaReceiptUiState(
        {
          paymentStatus: 'PAID',
          paymentMethod: 'mpesa',
          paymentReference: '',
        },
        now
      ),
      { kind: 'missing_historical' }
    );

    // Cash+Loyalty mixed booking with CSH ref -> non_mpesa_ref (never pending_callback / missing_historical)
    assert.deepEqual(
      getMpesaReceiptUiState(
        {
          paymentStatus: 'PAID',
          paymentMethod: 'mixed',
          paymentReference: 'CSH-9988',
        },
        now
      ),
      { kind: 'non_mpesa_ref', ref: 'CSH-9988' }
    );

    assert.deepEqual(
      getMpesaReceiptUiState(
        {
          paymentStatus: 'PAID',
          paymentMethod: 'mixed',
          paymentReference: '',
        },
        now
      ),
      { kind: 'none' }
    );

    // Digital Wallet settlement with WLT receipt (even with an abandoned STK checkout ID) -> wallet, never pending_callback
    assert.deepEqual(
      getMpesaReceiptUiState(
        {
          paymentStatus: 'PAID',
          paymentMethod: 'wallet',
          mpesaCheckoutRequestId: 'ws_CO_abandoned',
          latestReceiptNumber: 'WLT-EG-202611-000014',
          paymentReference: 'WLT-EG-202611-000014',
          paymentConfirmedAt: now - 60 * 1000,
        },
        now
      ),
      { kind: 'wallet', receipt: 'WLT-EG-202611-000014' }
    );
  });
});

describe('M-Pesa callback URL token extraction & constant-time matching', () => {
  it('extracts valid callback tokens from stk-callback and tx-status-callback URLs', () => {
    assert.equal(
      extractCallbackTokenFromUrl('https://cycleflow.site/api/payments/stk-callback/secretToken12345678?foo=1'),
      'secretToken12345678'
    );
    assert.equal(
      extractCallbackTokenFromUrl('https://cycleflow.site/api/payments/tx-status-callback/abc%5Fdef_1234567890'),
      'abc_def_1234567890'
    );
    assert.equal(
      extractCallbackTokenFromUrl('https://cycleflow.site/api/payments/stk-callback/short'),
      null
    );
    assert.equal(extractCallbackTokenFromUrl('https://cycleflow.site/other/route/secretToken12345678'), null);
    assert.equal(extractCallbackTokenFromUrl(null), null);
  });

  it('matches valid tokens in constant time and rejects short, empty, or mismatched tokens', () => {
    const valid = ['primaryCallbackToken_12345', 'tenantCallbackToken_67890'];
    assert.equal(matchCallbackToken('primaryCallbackToken_12345', valid), true);
    assert.equal(matchCallbackToken(' tenantCallbackToken_67890 ', valid), true);
    assert.equal(matchCallbackToken('primaryCallbackToken_99999', valid), false);
    assert.equal(matchCallbackToken('shorttoken', [...valid, 'shorttoken']), false);
    assert.equal(matchCallbackToken('primaryCallbackToken_12345', []), false);
  });
});

describe('CMS legacy stock/AI image sanitization', () => {
  const LEGACY_UNSPLASH = 'https://images.unsplash.com/photo-1541625602330-2277a4c46182?auto=format&fit=crop&w=1200';
  const LEGACY_GOOGLE_AI = 'https://lh3.googleusercontent.com/aida-public/AB6AXuLegacyAssetExample123';
  const FIREBASE_MEDIA = 'https://firebasestorage.googleapis.com/v0/b/cycleflow-prod.appspot.com/o/organisations%2Fegerton%2Fhero.jpg?alt=media';

  it('locates disallowed stock/AI URLs recursively and ignores valid Firebase Storage media', () => {
    const doc = {
      heroHeadline: 'Ride across Egerton',
      heroSlides: [
        { headline: 'Slide 1', image: LEGACY_UNSPLASH },
        { headline: 'Slide 2', image: FIREBASE_MEDIA },
      ],
    };
    assert.equal(findDisallowedImageUrl(doc), 'heroSlides[0].image');
    assert.equal(
      findDisallowedImageUrl({
        heroHeadline: 'Updated copy',
        heroSlides: [{ headline: 'Slide 1', image: FIREBASE_MEDIA }],
      }),
      null
    );
  });

  it('strips legacy stock/AI URLs recursively on read without disturbing text or Firebase media', () => {
    const legacyDoc = {
      heroHeadline: 'Egerton Campus',
      heroSlides: [
        { headline: 'Morning ride', image: LEGACY_UNSPLASH },
        { headline: 'Real bike', image: FIREBASE_MEDIA },
      ],
      _draft: {
        heroSlides: [{ headline: 'Draft slide', image: LEGACY_GOOGLE_AI }],
      },
    };
    const cleaned = stripDisallowedImageUrls(legacyDoc);
    assert.equal(cleaned.heroHeadline, 'Egerton Campus');
    assert.equal(cleaned.heroSlides[0].image, '');
    assert.equal(cleaned.heroSlides[0].headline, 'Morning ride');
    assert.equal(cleaned.heroSlides[1].image, FIREBASE_MEDIA);
    assert.equal(cleaned._draft.heroSlides[0].image, '');
    assert.equal(findDisallowedImageUrl(cleaned), null);
  });

  it('strips only pre-existing Firestore legacy URLs on save while still flagging newly added disallowed URLs', () => {
    const storedFirestoreDoc = {
      heroSlides: [
        { headline: 'Slide 1', image: LEGACY_UNSPLASH },
        { headline: 'Slide 2', image: LEGACY_GOOGLE_AI },
      ],
    };
    const legacySet = collectDisallowedImageUrls(storedFirestoreDoc);
    assert.equal(legacySet.size, 2);

    // Unrelated text save carrying untouched legacy heroSlides[0].image should clean cleanly
    const textEditPayload = {
      heroHeadline: 'Fresh headline from quick edit',
      heroSlides: [
        { headline: 'Slide 1', image: LEGACY_UNSPLASH },
        { headline: 'Slide 2', image: FIREBASE_MEDIA },
      ],
    };
    const cleanedForSave = stripListedImageUrls(textEditPayload, legacySet);
    assert.equal(findDisallowedImageUrl(cleanedForSave), null);
    assert.equal(cleanedForSave.heroSlides[0].image, '');
    assert.equal(cleanedForSave.heroSlides[1].image, FIREBASE_MEDIA);

    // Explicitly supplying a NEW disallowed stock URL must still remain and be flagged
    const newStockPayload = {
      heroSlides: [
        { headline: 'Slide 1', image: 'https://images.unsplash.com/photo-999999999999' },
      ],
    };
    const afterStrip = stripListedImageUrls(newStockPayload, legacySet);
    assert.equal(findDisallowedImageUrl(afterStrip), 'heroSlides[0].image');
  });
});

describe('Firebase Admin storage bucket resolution & download URLs', () => {
  it('resolves storageBucket from FIREBASE_CONFIG when NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET is unset (App Hosting runtime)', () => {
    const appHostingEnv = {
      FIREBASE_CONFIG: JSON.stringify({
        databaseURL: '',
        projectId: 'swift-pedals',
        storageBucket: 'swift-pedals.firebasestorage.app',
      }),
    };
    assert.equal(resolveFirebaseProjectId(appHostingEnv), 'swift-pedals');
    assert.equal(resolveFirebaseStorageBucket(appHostingEnv), 'swift-pedals.firebasestorage.app');
  });

  it('prefers explicit bucket env vars and normalizes gs:// prefixes and quotes', () => {
    assert.equal(normalizeStorageBucketName(' "gs://my-bucket.firebasestorage.app/" '), 'my-bucket.firebasestorage.app');
    assert.equal(normalizeStorageBucketName('   '), null);
    assert.equal(
      resolveFirebaseStorageBucket({
        FIREBASE_STORAGE_BUCKET: 'gs://override-bucket.firebasestorage.app/',
        NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: 'public-bucket.firebasestorage.app',
        FIREBASE_CONFIG: JSON.stringify({ storageBucket: 'config-bucket.firebasestorage.app' }),
      }),
      'override-bucket.firebasestorage.app'
    );
    assert.equal(
      resolveFirebaseStorageBucket({
        NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: 'public-bucket.firebasestorage.app',
        FIREBASE_CONFIG: JSON.stringify({ storageBucket: 'config-bucket.firebasestorage.app' }),
      }),
      'public-bucket.firebasestorage.app'
    );
  });

  it('falls back to FIREBASE_WEBAPP_CONFIG or default project bucket when env vars are missing', () => {
    assert.equal(
      resolveFirebaseStorageBucket({
        FIREBASE_WEBAPP_CONFIG: JSON.stringify({
          projectId: 'custom-proj',
          storageBucket: 'custom-proj.firebasestorage.app',
        }),
      }),
      'custom-proj.firebasestorage.app'
    );
    assert.equal(resolveFirebaseProjectId({}), DEFAULT_FIREBASE_PROJECT_ID);
    assert.equal(resolveFirebaseStorageBucket({}), DEFAULT_FIREBASE_STORAGE_BUCKET);
    assert.equal(
      resolveFirebaseStorageBucket({ FIREBASE_PROJECT_ID: 'other-tenant' }),
      'other-tenant.firebasestorage.app'
    );
  });

  it('builds valid Firebase Storage download URLs and rejects empty bucket names', () => {
    const url = buildFirebaseDownloadUrl(
      'swift-pedals.firebasestorage.app',
      'businesses/egerton/bikes/EC-045/primary.jpg',
      'tok-123'
    );
    assert.equal(
      url,
      'https://firebasestorage.googleapis.com/v0/b/swift-pedals.firebasestorage.app/o/businesses%2Fegerton%2Fbikes%2FEC-045%2Fprimary.jpg?alt=media&token=tok-123'
    );
    assert.throws(() => buildFirebaseDownloadUrl('', 'businesses/egerton/bikes/EC-045/primary.jpg', 'tok-123'));
  });
});

