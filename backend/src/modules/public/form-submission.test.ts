import { describe, expect, it, vi, beforeEach } from 'vitest';

// Form intake: every marketing form (brief / contact / support / B2B) is
// delivered to the ONE configured site-contact email, tagged with its source.
// Fail-closed: no configured destination means the submission is refused.

const state = vi.hoisted(() => ({
  contactEmail: 'hello@packagepro.test' as string | null,
  sends: [] as Array<{ to: string; replyTo?: string; subject: string; text?: string; html?: string }>,
}));

vi.mock('../settings/site-contact-settings.service', () => ({
  getSiteContactSetting: vi.fn(async () => ({
    saved: { phone: null, email: state.contactEmail, addressEn: null, addressAr: null },
  })),
}));
vi.mock('../../services/email/email.service', () => ({
  emailService: {
    sendEmail: vi.fn(async (options: (typeof state.sends)[number]) => {
      state.sends.push(options);
    }),
  },
}));

import { deliverFormSubmission, formSubmissionSchema, FORM_SOURCES } from './form-submission';

const VALID = {
  source: 'brief',
  name: 'Mona Hassan',
  email: '  MONA@Example.COM ',
  message: 'I need 500 mailer boxes',
  details: { quantity: 500, boxType: 'mailer' },
};

beforeEach(() => {
  state.contactEmail = 'hello@packagepro.test';
  state.sends.length = 0;
});

describe('form intake delivery', () => {
  it('sends every form to the one configured site-contact email, tagged with its source', async () => {
    for (const source of FORM_SOURCES) {
      state.sends.length = 0;
      const result = await deliverFormSubmission({ ...VALID, source });
      expect(result).toEqual({ delivered: true, source });
      expect(state.sends).toHaveLength(1);
      expect(state.sends[0]!.to).toBe('hello@packagepro.test');
    }
  });

  it('replies to the submitter and renders name, normalized email, phone, subject and details', async () => {
    await deliverFormSubmission({ ...VALID, phone: '+20100111222', subject: 'Quote for mailers' });
    const sent = state.sends[0]!;
    expect(sent.replyTo).toBe('mona@example.com');
    expect(sent.subject).toBe('[Design brief] Quote for mailers');
    expect(sent.text).toContain('Name: Mona Hassan');
    expect(sent.text).toContain('Email: mona@example.com');
    expect(sent.text).toContain('Phone: +20100111222');
    expect(sent.text).toContain('quantity: 500');
    expect(sent.text).toContain('boxType: mailer');
    expect(sent.text).toContain('I need 500 mailer boxes');
  });

  it('labels each source distinctly in the subject', async () => {
    const seen: string[] = [];
    for (const source of FORM_SOURCES) {
      state.sends.length = 0;
      await deliverFormSubmission({ ...VALID, source });
      seen.push(state.sends[0]!.subject);
    }
    expect(new Set(seen).size).toBe(FORM_SOURCES.length);
  });

  it('fails closed when no contact email is configured (nothing is sent)', async () => {
    state.contactEmail = null;
    await expect(deliverFormSubmission(VALID)).rejects.toMatchObject({
      statusCode: 503,
      code: 'FORM_INTAKE_NOT_CONFIGURED',
    });
    expect(state.sends).toHaveLength(0);
  });

  it('escapes HTML in submitter content inside the rendered email', async () => {
    await deliverFormSubmission({ ...VALID, message: '<script>alert(1)</script> hi' });
    expect(state.sends[0]!.html).not.toContain('<script>');
    expect(state.sends[0]!.html).toContain('&lt;script&gt;');
  });
});

describe('formSubmissionSchema', () => {
  it('rejects a source outside the four forms', () => {
    expect(formSubmissionSchema.safeParse({ ...VALID, source: 'invoice' }).success).toBe(false);
  });

  it('rejects a missing/blank name, message, and a malformed email', () => {
    expect(formSubmissionSchema.safeParse({ ...VALID, name: '  ' }).success).toBe(false);
    expect(formSubmissionSchema.safeParse({ ...VALID, message: '' }).success).toBe(false);
    expect(formSubmissionSchema.safeParse({ ...VALID, email: 'not-an-email' }).success).toBe(false);
  });

  it('maps a zod failure to a 400 AppError at the service boundary', async () => {
    await expect(deliverFormSubmission({ ...VALID, source: 'invoice' })).rejects.toMatchObject({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
    });
    expect(state.sends).toHaveLength(0);
  });
});
