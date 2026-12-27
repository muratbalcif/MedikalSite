import { BadRequestException } from '@nestjs/common';
import {
  collectRefs,
  SECTION_TYPES,
  seoSchema,
  validateSectionConfig,
  validateWith,
} from './section-registry';

const ID = '3f2b8c1e-5b0a-4c39-9a41-0d8f6a2f1b11';

describe('section registry', () => {
  it('accepts an empty config for every type and fills defaults', () => {
    for (const type of SECTION_TYPES) {
      expect(validateSectionConfig(type, undefined)).toMatchObject({
        background: 'NONE',
      });
    }
    expect(validateSectionConfig('PRODUCT_CAROUSEL', {})).toMatchObject({
      source: 'NEWEST',
      columnsDesktop: 5,
      columnsTablet: 3,
      columnsMobile: 2,
    });
  });

  it('rejects unknown types, including inherited object keys', () => {
    expect(() => validateSectionConfig('NOPE', {})).toThrow(
      BadRequestException,
    );
    expect(() => validateSectionConfig('constructor', {})).toThrow(
      BadRequestException,
    );
  });

  it('pins the source of dedicated product types', () => {
    expect(
      validateSectionConfig('BEST_SELLERS', { source: 'MANUAL' }).source,
    ).toBe('BEST_SELLING');
  });

  it.each([
    ['CATEGORY', 'Kategori seçin'],
    ['BRAND', 'Marka seçin'],
  ])('requires a record when the source is %s', (source, message) => {
    try {
      validateSectionConfig('PRODUCT_GRID', { source });
      throw new Error('expected a validation error');
    } catch (error) {
      expect((error as BadRequestException).getResponse()).toMatchObject({
        message: [message],
      });
    }
  });

  it.each([
    'javascript:alert(1)',
    '//evil.example',
    '/\\evil.example',
    'data:text/html,x',
  ])('rejects unsafe link %s', (buttonUrl) => {
    expect(() => validateSectionConfig('HERO_BANNER', { buttonUrl })).toThrow(
      BadRequestException,
    );
    expect(() => validateWith(seoSchema, { canonicalUrl: buttonUrl })).toThrow(
      BadRequestException,
    );
  });

  it('sanitizes HTML and drops unknown keys', () => {
    const config = validateSectionConfig('HTML_CONTENT', {
      html: '<p onclick="x()">Merhaba</p><script>alert(1)</script><a href="javascript:x">a</a><a href="/products?a=1&b=2">b</a>',
      evil: true,
    });
    expect(config.html).toBe(
      '<p>Merhaba</p><a>a</a><a href="/products?a=1&amp;b=2" target="_blank" rel="noopener noreferrer">b</a>',
    );
    expect(config).not.toHaveProperty('evil');
    // Saving the same section twice must not escape it again.
    expect(validateSectionConfig('HTML_CONTENT', config).html).toBe(
      config.html,
    );
  });

  it('collects referenced ids from the config and its items', () => {
    const refs = collectRefs(
      validateSectionConfig('PROMO_BANNER', {
        items: [{ linkType: 'CATEGORY', categoryId: ID }],
      }),
    );
    expect(refs.category).toEqual([ID]);
    expect(
      collectRefs(
        validateSectionConfig('PRODUCT_CAROUSEL', {
          source: 'MANUAL',
          productIds: [ID],
        }),
      ).product,
    ).toEqual([ID]);
  });
});
