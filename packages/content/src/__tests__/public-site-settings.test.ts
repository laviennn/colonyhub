import { describe, expect, it } from 'vitest';
import {
  CONTACT_EMAIL,
  CONTACT_INSTAGRAM_URL,
  CONTACT_WHATSAPP_DIGITS,
  CONTACT_WHATSAPP_DISPLAY,
  CTA_SLOT_KEYS,
  PUBLIC_PAGE_KEYS,
  applySettingsPatch,
  buildMailtoHref,
  buildOrganizationJsonLd,
  serializeJsonLd,
  buildWhatsappHref,
  diffResolvedSettings,
  fillContactTokens,
  getDictionary,
  getPublicPagesContent,
  getServiceDetailBySlug,
  getSettingsWarnings,
  normalizeSocialUrl,
  normalizeWhatsappNumber,
  publicSettingsOverridesSchema,
  publicSettingsPatchSchema,
  resolveCtaHref,
  resolvePublicSettings,
} from '../index';

describe('public site settings — defaults (F01)', () => {
  const resolved = resolvePublicSettings({});

  it('empty overrides reproduce every current contact value', () => {
    expect(resolved.contact.email).toBe(CONTACT_EMAIL);
    expect(resolved.contact.whatsappDigits).toBe(CONTACT_WHATSAPP_DIGITS);
    expect(resolved.contact.whatsappDisplay).toBe(CONTACT_WHATSAPP_DISPLAY);
    expect(resolved.contact.whatsappE164).toBe(`+${CONTACT_WHATSAPP_DIGITS}`);
    expect(resolved.social.instagram).toEqual({
      enabled: true,
      url: CONTACT_INSTAGRAM_URL,
      handle: '@colonyhub.id',
    });
    expect(resolved.sameAs).toEqual([CONTACT_INSTAGRAM_URL]);
  });

  it('empty overrides reproduce every current page title and description', () => {
    for (const locale of ['en', 'id'] as const) {
      const dict = getDictionary(locale);
      const pages = getPublicPagesContent(locale);
      expect(resolved.seo[locale].home.title).toBe(dict.seo.homeTitle);
      expect(resolved.seo[locale].home.description).toBe(dict.seo.homeDescription);
      expect(resolved.seo[locale].services.title).toBe(pages.servicesPage.seoTitle);
      expect(resolved.seo[locale].approach.title).toBe(pages.approachPage.seoTitle);
      expect(resolved.seo[locale].about.title).toBe(pages.aboutPage.seoTitle);
      expect(resolved.seo[locale].insights.title).toBe(pages.insightsPage.seoTitle);
      expect(resolved.seo[locale].contact.title).toBe(pages.contactPage.seoTitle);
      expect(resolved.seo[locale].privacy.title).toBe(pages.privacyPage.seoTitle);
      const strategy = getServiceDetailBySlug('strategy')!;
      expect(resolved.seo[locale]['service-strategy'].title).toBe(strategy.seoTitle[locale]);
      // Share titles inherit the effective page values.
      expect(resolved.seo[locale].home.ogTitle).toBe(dict.seo.homeTitle);
      expect(resolved.seo[locale].home.ogDescription).toBe(dict.seo.homeDescription);
    }
    expect(PUBLIC_PAGE_KEYS).toHaveLength(13);
  });

  it('empty overrides reproduce current CTA labels and destinations', () => {
    const dict = getDictionary('en');
    expect(resolved.cta.header.destination).toBe('contact');
    expect(resolved.cta.header.locales.en.label).toBe(dict.cta.short);
    expect(resolved.cta.home_bottom.locales.en.label).toBe(dict.cta.long);
    expect(resolved.cta.hero_card.locales.en.label).toBe(dict.hero.card.cta);
    expect(resolved.cta.floating_chat.destination).toBe('whatsapp');
    expect(resolved.cta.floating_chat.locales.en.message).toBe(dict.chat.defaultMessage);
    expect(resolveCtaHref(resolved, 'header', 'en')).toBe('/contact');
    expect(resolveCtaHref(resolved, 'header', 'id')).toBe('/id/contact');
    expect(resolveCtaHref(resolved, 'floating_chat', 'en')).toBe(
      `https://wa.me/${CONTACT_WHATSAPP_DIGITS}?text=${encodeURIComponent(dict.chat.defaultMessage)}`,
    );
    for (const slot of CTA_SLOT_KEYS) {
      expect(resolved.cta[slot].locales.id.label.length).toBeGreaterThan(0);
    }
  });
});

describe('public site settings — overrides and patches (F01)', () => {
  it('removing one ID override restores the ID default and keeps EN', () => {
    let overrides = applySettingsPatch(
      {},
      publicSettingsPatchSchema.parse({
        seo: {
          en: { about: { title: 'About colonyhub | EN override' } },
          id: { about: { title: 'Tentang colonyhub | ID override' } },
        },
      }),
    );
    overrides = applySettingsPatch(
      overrides,
      publicSettingsPatchSchema.parse({ seo: { id: { about: { title: null } } } }),
    );
    const resolved = resolvePublicSettings(overrides);
    expect(resolved.seo.en.about.title).toBe('About colonyhub | EN override');
    expect(resolved.seo.id.about.title).toBe(getPublicPagesContent('id').aboutPage.seoTitle);
    // A cleared branch is pruned, not stored as empty objects.
    expect(overrides.seo?.id).toBeUndefined();
  });

  it('absent fields in a patch keep the stored value', () => {
    const first = applySettingsPatch(
      {},
      publicSettingsPatchSchema.parse({ contact: { email: 'team@colonyhub.id' } }),
    );
    const second = applySettingsPatch(
      first,
      publicSettingsPatchSchema.parse({ seo: { en: { home: { description: 'A new home description for testing.' } } } }),
    );
    expect(second.contact?.email).toBe('team@colonyhub.id');
  });

  it('one WhatsApp number change reaches every WhatsApp link, including contextual ones', () => {
    const overrides = applySettingsPatch(
      {},
      publicSettingsPatchSchema.parse({ contact: { whatsapp: '+62 812-3456-7890' } }),
    );
    const resolved = resolvePublicSettings(overrides);
    expect(resolved.contact.whatsappDigits).toBe('6281234567890');
    expect(resolveCtaHref(resolved, 'floating_chat', 'id')).toMatch(/^https:\/\/wa\.me\/6281234567890\?text=/);
    expect(resolveCtaHref(resolved, 'footer_whatsapp', 'en')).toMatch(/^https:\/\/wa\.me\/6281234567890\?text=/);
    expect(buildWhatsappHref(resolved.contact.whatsappDigits, 'Halo')).toBe('https://wa.me/6281234567890?text=Halo');
  });

  it('a CTA can be pointed at WhatsApp or email, with an encoded message', () => {
    const overrides = applySettingsPatch(
      {},
      publicSettingsPatchSchema.parse({
        cta: {
          header: { destination: 'whatsapp', en: { message: 'Hi & "hello" <b>' } },
          about_bottom: { destination: 'email', id: { message: 'Halo tim' } },
        },
      }),
    );
    const resolved = resolvePublicSettings(overrides);
    expect(resolveCtaHref(resolved, 'header', 'en')).toBe(
      `https://wa.me/${CONTACT_WHATSAPP_DIGITS}?text=${encodeURIComponent('Hi & "hello" <b>')}`,
    );
    expect(resolveCtaHref(resolved, 'about_bottom', 'id')).toBe(buildMailtoHref(CONTACT_EMAIL, 'Halo tim'));
  });

  it('disabling Instagram removes it from sameAs', () => {
    const overrides = applySettingsPatch(
      {},
      publicSettingsPatchSchema.parse({ social: { instagram: { enabled: false } } }),
    );
    const resolved = resolvePublicSettings(overrides);
    expect(resolved.social.instagram.enabled).toBe(false);
    expect(resolved.sameAs).toEqual([]);
  });

  it('contact tokens in copy follow the effective contact', () => {
    const overrides = applySettingsPatch({}, publicSettingsPatchSchema.parse({ contact: { email: 'hi@colonyhub.id' } }));
    const resolved = resolvePublicSettings(overrides);
    expect(fillContactTokens('Write to {email} or {instagram}.', resolved)).toBe(
      'Write to hi@colonyhub.id or @colonyhub.id.',
    );
  });
});

describe('public site settings — validation (F01)', () => {
  it('rejects unknown keys, locales, pages and slots', () => {
    expect(publicSettingsPatchSchema.safeParse({ hacker: 1 }).success).toBe(false);
    expect(publicSettingsPatchSchema.safeParse({ seo: { fr: {} } }).success).toBe(false);
    expect(publicSettingsPatchSchema.safeParse({ seo: { en: { blog: { title: 'x' } } } }).success).toBe(false);
    expect(publicSettingsPatchSchema.safeParse({ cta: { sidebar: { destination: 'contact' } } }).success).toBe(false);
    expect(publicSettingsPatchSchema.safeParse({ social: { tiktok: { enabled: true } } }).success).toBe(false);
  });

  it('rejects wrong types, control characters and over-long text', () => {
    expect(publicSettingsPatchSchema.safeParse({ seo: { en: { home: { title: 42 } } } }).success).toBe(false);
    expect(publicSettingsPatchSchema.safeParse({ seo: { en: { home: { title: 'bad\u0000title' } } } }).success).toBe(false);
    expect(publicSettingsPatchSchema.safeParse({ seo: { en: { home: { title: 'x'.repeat(121) } } } }).success).toBe(false);
    expect(publicSettingsPatchSchema.safeParse({ seo: { en: { home: { description: 'x'.repeat(321) } } } }).success).toBe(false);
    expect(publicSettingsPatchSchema.safeParse({ cta: { header: { en: { label: 'x'.repeat(81) } } } }).success).toBe(false);
    expect(publicSettingsPatchSchema.safeParse({ cta: { header: { en: { message: 'x'.repeat(1001) } } } }).success).toBe(false);
    expect(publicSettingsPatchSchema.safeParse({ seo: { en: { home: { title: '   ' } } } }).success).toBe(false);
  });

  it('allows line breaks in messages but not in titles', () => {
    expect(publicSettingsPatchSchema.safeParse({ cta: { header: { en: { message: 'Hi\nthere' } } } }).success).toBe(true);
    expect(publicSettingsPatchSchema.safeParse({ seo: { en: { home: { title: 'Hi\nthere' } } } }).success).toBe(false);
  });

  it('rejects a destination the slot does not allow', () => {
    expect(publicSettingsPatchSchema.safeParse({ cta: { floating_chat: { destination: 'email' } } }).success).toBe(false);
    expect(publicSettingsPatchSchema.safeParse({ cta: { header: { destination: 'ftp' } } }).success).toBe(false);
  });

  it('normalizes and validates WhatsApp numbers', () => {
    expect(normalizeWhatsappNumber('+62 896-7529-3838')).toBe('6289675293838');
    expect(normalizeWhatsappNumber('(+62) 896 7529 3838')).toBe('6289675293838');
    expect(normalizeWhatsappNumber('0896-7529-3838')).toBe('6289675293838');
    expect(() => normalizeWhatsappNumber('+62 896 ext 12')).toThrow();
    expect(() => normalizeWhatsappNumber('1234567890123456')).toThrow();
    expect(() => normalizeWhatsappNumber('12345')).toThrow();
    expect(publicSettingsPatchSchema.safeParse({ contact: { whatsapp: 'call me' } }).success).toBe(false);
  });

  it('validates email addresses', () => {
    expect(publicSettingsPatchSchema.safeParse({ contact: { email: 'not-an-email' } }).success).toBe(false);
    expect(publicSettingsPatchSchema.safeParse({ contact: { email: 'a@b.co\r\nBcc: x@y.z' } }).success).toBe(false);
    const ok = publicSettingsPatchSchema.parse({ contact: { email: ' Team@ColonyHub.id ' } });
    expect(ok.contact?.email).toBe('team@colonyhub.id');
  });

  it('accepts only exact official Instagram profile URLs', () => {
    expect(normalizeSocialUrl('instagram', 'https://www.instagram.com/colonyhub.id/')).toBe(
      'https://instagram.com/colonyhub.id',
    );
    for (const bad of [
      'http://instagram.com/colonyhub.id',
      'https://instagram.com.evil.io/colonyhub.id',
      'https://evil.io/instagram.com/colonyhub.id',
      'https://user:pass@instagram.com/colonyhub.id',
      'https://instagram.com:8443/colonyhub.id',
      'https://instagram.com/colonyhub.id?ref=x',
      'https://instagram.com/colonyhub.id#top',
      'https://instagram.com/p/abc/def',
      'javascript:alert(1)',
    ]) {
      expect(() => normalizeSocialUrl('instagram', bad)).toThrow();
    }
  });

  it('stored overrides schema rejects null (null only exists in patches)', () => {
    expect(publicSettingsOverridesSchema.safeParse({ contact: { email: null } }).success).toBe(false);
  });
});

describe('public site settings — warnings and diff (F01)', () => {
  it('warns when a title exceeds the 60-character editorial guideline', () => {
    const overrides = applySettingsPatch(
      {},
      publicSettingsPatchSchema.parse({ seo: { en: { home: { title: 'x'.repeat(70) } } } }),
    );
    const warnings = getSettingsWarnings(resolvePublicSettings(overrides));
    expect(warnings.some((w) => w.field === 'seo.en.home.title')).toBe(true);
    expect(getSettingsWarnings(resolvePublicSettings({})).filter((w) => w.field.endsWith('.title'))).toEqual([]);
  });

  it('diff lists the changed destination and every affected href', () => {
    const before = resolvePublicSettings({});
    const after = resolvePublicSettings(
      applySettingsPatch({}, publicSettingsPatchSchema.parse({ contact: { whatsapp: '6281234567890' } })),
    );
    const diff = diffResolvedSettings(before, after);
    expect(diff.find((d) => d.field === 'contact.whatsappDigits')).toMatchObject({
      before: CONTACT_WHATSAPP_DIGITS,
      after: '6281234567890',
    });
    expect(diff.some((d) => d.field === 'cta.floating_chat.href.en')).toBe(true);
    expect(diffResolvedSettings(before, resolvePublicSettings({}))).toEqual([]);
  });
});

describe('public site settings — consumers (F04)', () => {
  it('contact meta description keeps the official email by default and follows an override', () => {
    expect(resolvePublicSettings({}).seo.en.contact.description).toContain(CONTACT_EMAIL);
    expect(resolvePublicSettings({}).seo.id.contact.description).toContain('@colonyhub.id');
    const resolved = resolvePublicSettings(
      applySettingsPatch({}, publicSettingsPatchSchema.parse({ contact: { email: 'team@colonyhub.id' } })),
    );
    expect(resolved.seo.en.contact.description).toContain('team@colonyhub.id');
    expect(resolved.seo.en.contact.description).not.toContain('{email}');
  });

  it('Organization JSON-LD uses settings contact and omits sameAs when no profile is enabled', () => {
    const withProfile = buildOrganizationJsonLd({ sameAs: [CONTACT_INSTAGRAM_URL], email: 'a@b.id', telephone: '+628123' });
    expect(withProfile.sameAs).toEqual([CONTACT_INSTAGRAM_URL]);
    expect(withProfile.email).toBe('a@b.id');
    const without = buildOrganizationJsonLd({ sameAs: [] });
    expect('sameAs' in without).toBe(false);
    // Markup in a CMS value cannot break out of the JSON-LD script tag.
    expect(serializeJsonLd({ name: '</script><script>alert(1)</script>' })).not.toContain('</script>');
  });
});
