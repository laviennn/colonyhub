import { describe, expect, it } from 'vitest';
import { pageRules } from '../page-rules';

describe('pageRules', () => {
  it('sets A4 and counts the pages in the language of the document', () => {
    expect(pageRules('Proposal PRO-2027-0001', 'id')).toContain('size:A4');
    expect(pageRules('Proposal PRO-2027-0001', 'id')).toContain('"Halaman " counter(page) " dari " counter(pages)');
    expect(pageRules('Proposal PRO-2027-0001', 'en')).toContain('"Page " counter(page) " of " counter(pages)');
    expect(pageRules('Proposal PRO-2027-0001', 'en')).toContain('content:"colonyhub · Proposal PRO-2027-0001"');
  });

  it('leaves a cover without margins and page number', () => {
    expect(pageRules('Contoh', 'id')).toContain('@page cover{margin:0;@bottom-left{content:none}@bottom-right{content:none}}');
  });

  it('keeps a name inside its text, whatever is in it', () => {
    const rules = pageRules('a"b\\c</style><script>\nd', 'id');
    expect(rules).not.toMatch(/[<\n]/);
    expect(rules).toContain('content:"colonyhub · a\\22 b\\5c c\\3c /style>\\3c script>\\a d"');
  });
});
