import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  normalizeCmsOrgId,
  sanitizeCmsHref,
  setByPath,
  applyFieldPatches,
  deepMergeCmsRecords,
  mergeDraftPatches,
  reorderListItem,
  resolveSectionOrder,
} from '../../src/lib/cms/cmsUtils.ts';

import {
  sanitizeCmsImageUrl,
  stripDisallowedImageUrls,
  collectDisallowedImageUrls,
} from '../../src/lib/cms/imagePolicy.ts';

describe('CMS Utility Functions & Integrity Guarantees', () => {
  it('normalizes empty and legacy campus-cruisers org IDs to egerton', () => {
    assert.equal(normalizeCmsOrgId(undefined), 'egerton');
    assert.equal(normalizeCmsOrgId(''), 'egerton');
    assert.equal(normalizeCmsOrgId('  campus-cruisers  '), 'egerton');
    assert.equal(normalizeCmsOrgId('platform'), 'platform');
    assert.equal(normalizeCmsOrgId('org-123'), 'org-123');
  });

  it('blocks XSS protocols in href destinations while keeping safe internal and external links', () => {
    assert.equal(sanitizeCmsHref('javascript:alert(1)', '/egerton'), '/egerton');
    assert.equal(sanitizeCmsHref('DATA:text/html,<script>', '#'), '#');
    assert.equal(sanitizeCmsHref('//evil.com/phish', '/safe'), '/safe');
    assert.equal(sanitizeCmsHref('vbscript:msgbox(1)', '#'), '#');
    assert.equal(sanitizeCmsHref('/egerton/rides'), '/egerton/rides');
    assert.equal(sanitizeCmsHref('#membership'), '#membership');
    assert.equal(sanitizeCmsHref('https://cycleflow.site/pricing'), 'https://cycleflow.site/pricing');
    assert.equal(sanitizeCmsHref('mailto:hello@cycleflow.site'), 'mailto:hello@cycleflow.site');
    assert.equal(sanitizeCmsHref('tel:+254700000000'), 'tel:+254700000000');
  });

  it('preserves explicit empty arrays in deepMergeCmsRecords instead of reverting to defaults', () => {
    const defaults = {
      heroHeadline: 'Default Title',
      cards: [{ id: '1', title: 'Default Card' }],
      nested: { a: 'baseA', b: 'baseB', arr: ['x', 'y'] },
    };
    const stored = {
      heroHeadline: 'Custom Title',
      cards: [],
      nested: { b: 'overrideB', arr: [] },
    };

    const merged = deepMergeCmsRecords(defaults, stored);
    assert.equal(merged.heroHeadline, 'Custom Title');
    assert.deepEqual(merged.cards, []);
    assert.equal(merged.nested.a, 'baseA');
    assert.equal(merged.nested.b, 'overrideB');
    assert.deepEqual(merged.nested.arr, []);
  });

  it('accumulates sequential draft field patches without clobbering prior edits', () => {
    const draft1 = {
      heroHeadline: 'Draft Headline',
      nested: { color: '#111111' },
    };
    const patch2 = {
      nested: { fontSize: 'xl' },
      footerNote: 'Saved later',
    };

    const combined = mergeDraftPatches(draft1, patch2);
    assert.equal(combined.heroHeadline, 'Draft Headline');
    assert.equal(combined.nested.color, '#111111');
    assert.equal(combined.nested.fontSize, 'xl');
    assert.equal(combined.footerNote, 'Saved later');
  });

  it('applies multiple atomic dot-path updates immutably via setByPath & applyFieldPatches', () => {
    const original = {
      hero: { title: 'Old', cta: { text: 'Ride', url: '/old' } },
      items: [{ title: 'Item 0' }, { title: 'Item 1' }],
    };

    const patched = applyFieldPatches(original, {
      'hero.cta.text': 'Book Now',
      'hero.cta.url': '/egerton/portal',
      'items.1.title': 'Updated Item 1',
      'sectionConfigs.hero.bgColor': '#FFF8EF',
    });

    assert.equal(original.hero.cta.text, 'Ride');
    assert.equal(patched.hero.cta.text, 'Book Now');
    assert.equal(patched.hero.cta.url, '/egerton/portal');
    assert.equal(patched.items[1].title, 'Updated Item 1');
    assert.equal(patched.sectionConfigs.hero.bgColor, '#FFF8EF');

    const single = setByPath(original, 'items.0.title', 'Zero');
    assert.equal(single.items[0].title, 'Zero');
    assert.equal(original.items[0].title, 'Item 0');
  });

  it('reorders items and resolves section ordering cleanly including custom blocks', () => {
    const list = ['a', 'b', 'c', 'd'];
    assert.deepEqual(reorderListItem(list, 1, 3), ['a', 'c', 'd', 'b']);
    assert.deepEqual(list, ['a', 'b', 'c', 'd']);
    assert.deepEqual(reorderListItem(list, -1, 2), ['a', 'b', 'c', 'd']);

    const defaultSections = ['hero', 'about', 'fleet', 'cta'];
    const saved = ['fleet', 'custom_banner_1', 'hero'];
    assert.deepEqual(resolveSectionOrder(defaultSections, saved), [
      'fleet',
      'custom_banner_1',
      'hero',
      'about',
      'cta',
    ]);
  });

  it('strips disallowed third-party URLs while preserving allowed Firebase Storage URLs', () => {
    const firebaseUrl =
      'https://firebasestorage.googleapis.com/v0/b/cycleflow-prod.firebasestorage.app/o/egerton%2Fhero.jpg?alt=media&token=abc';
    const externalUrl = 'https://images.unsplash.com/photo-123';

    assert.equal(sanitizeCmsImageUrl(firebaseUrl), firebaseUrl);
    assert.equal(sanitizeCmsImageUrl(externalUrl), '');

    const payload = {
      heroBgImage: firebaseUrl,
      badCover: externalUrl,
      nested: [{ imageUrl: externalUrl }, { imageUrl: firebaseUrl }],
    };

    const found = collectDisallowedImageUrls(payload);
    assert.deepEqual(Array.from(found), [externalUrl]);

    const cleaned = stripDisallowedImageUrls(payload);
    assert.equal(cleaned.heroBgImage, firebaseUrl);
    assert.equal(cleaned.badCover, '');
    assert.equal(cleaned.nested[0].imageUrl, '');
    assert.equal(cleaned.nested[1].imageUrl, firebaseUrl);
  });
});
