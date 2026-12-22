import { expect, it } from 'vitest';
import { mailtoHref, whatsappHref } from '../contact-links';

it('builds a wa.me address from digits only', () => {
  expect(whatsappHref('6281234567890')).toBe('https://wa.me/6281234567890');
  for (const bad of [null, '', '0812-3456', '62812?text=x', '../x', 'javascript:alert(1)', '1'.repeat(16)]) {
    expect(whatsappHref(bad)).toBeNull();
  }
});

it('keeps an email address from adding anything to the message', () => {
  expect(mailtoHref('budi@contoh.test')).toBe('mailto:budi@contoh.test');
  expect(mailtoHref('budi+a@contoh.test')).toBe('mailto:budi%2Ba@contoh.test');
  expect(mailtoHref('a?bcc=x&body=y@contoh.test')).toBe('mailto:a%3Fbcc%3Dx%26body%3Dy@contoh.test');
  for (const bad of [null, '', 'tanpa-at', 'a@b@c.test', 'a b@c.test']) expect(mailtoHref(bad)).toBeNull();
});
