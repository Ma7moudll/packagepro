import { validatePublish } from './product-publish-validation';
describe('validatePublish', () => {
  it('blocks customizable product without dimensions', () => {
    expect(validatePublish({ name: 'Mailer', subcategoryId: 'c1', moq: 30, customisable: true, minDimensions: null, maxDimensions: null }).ok).toBe(false);
  });
  it('allows quote-only non-customizable product', () => {
    expect(validatePublish({ name: 'Mailer', subcategoryId: 'c1', moq: 30, customisable: false }).ok).toBe(true);
  });
  it('allows complete customizable product', () => {
    expect(validatePublish({ name: 'Mailer', subcategoryId: 'c1', moq: 30, customisable: true, minDimensions: { length: 10, width: 10, height: 5 }, maxDimensions: { length: 50, width: 50, height: 30 } }).ok).toBe(true);
  });
});
