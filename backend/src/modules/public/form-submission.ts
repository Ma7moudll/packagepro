import { z, ZodError } from 'zod';
import { getSiteContactSetting } from '../settings/site-contact-settings.service';
import { emailService } from '../../services/email/email.service';
import { AppError } from '../../utils/errors';

/**
 * Form intake for the marketing forms (brief / contact / support / B2B).
 * Every submission goes to the ONE configured destination: the site-contact
 * email address from SiteContactSetting (the same address the public footer
 * shows). Splitting the sources into separate destinations is a later,
 * deliberate change - until then each email is tagged with its source.
 *
 * Fail-closed: when no contact email is configured the submission is REFUSED
 * (503) instead of being silently dropped or faked as delivered.
 */

export const FORM_SOURCES = ['brief', 'contact', 'support', 'b2b'] as const;
export type FormSource = (typeof FORM_SOURCES)[number];

const SOURCE_LABEL: Record<FormSource, string> = {
  brief: 'Design brief',
  contact: 'Contact form',
  support: 'Support request',
  b2b: 'B2B inquiry',
};

export const formSubmissionSchema = z.object({
  source: z.enum(FORM_SOURCES),
  name: z.string().trim().min(1, 'Name is required').max(200),
  email: z.string().trim().toLowerCase().email('Invalid email format').max(320),
  phone: z.string().trim().max(40).optional(),
  subject: z.string().trim().max(200).optional(),
  message: z.string().trim().min(1, 'Message is required').max(5000),
  // Extra per-form fields (brief specs, order numbers, ...), rendered as lines.
  details: z.record(z.string(), z.unknown()).optional(),
});

export type FormSubmission = z.infer<typeof formSubmissionSchema>;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderDetails(details: Record<string, unknown> | undefined): string[] {
  if (!details) return [];
  const lines: string[] = [];
  for (const [key, value] of Object.entries(details)) {
    if (value === undefined || value === null || value === '') continue;
    lines.push(`${key}: ${String(value).slice(0, 500)}`);
    if (lines.length >= 50) break;
  }
  return lines;
}

export async function deliverFormSubmission(raw: unknown): Promise<{ delivered: true; source: FormSource }> {
  let submission: FormSubmission;
  try {
    submission = formSubmissionSchema.parse(raw);
  } catch (error) {
    if (error instanceof ZodError) {
      throw new AppError(400, 'Invalid form submission', 'VALIDATION_ERROR', error.issues);
    }
    throw error;
  }

  const contact = await getSiteContactSetting();
  const destination = contact.saved.email;
  if (!destination) {
    throw new AppError(503, 'Form intake is not configured', 'FORM_INTAKE_NOT_CONFIGURED');
  }

  const label = SOURCE_LABEL[submission.source];
  const detailLines = renderDetails(submission.details);
  const textLines = [
    `New ${label} submission`,
    '',
    `Name: ${submission.name}`,
    `Email: ${submission.email}`,
    ...(submission.phone ? [`Phone: ${submission.phone}`] : []),
    ...(submission.subject ? [`Subject: ${submission.subject}`] : []),
    ...detailLines,
    '',
    submission.message,
  ];
  const html = [
    `<p><strong>New ${escapeHtml(label)} submission</strong></p>`,
    `<p>Name: ${escapeHtml(submission.name)}<br/>Email: ${escapeHtml(submission.email)}${
      submission.phone ? `<br/>Phone: ${escapeHtml(submission.phone)}` : ''
    }${submission.subject ? `<br/>Subject: ${escapeHtml(submission.subject)}` : ''}</p>`,
    ...detailLines.map((line) => `<p>${escapeHtml(line)}</p>`),
    `<p>${escapeHtml(submission.message).replace(/\n/g, '<br/>')}</p>`,
  ].join('');

  await emailService.sendEmail({
    to: destination,
    replyTo: submission.email,
    subject: `[${label}] ${submission.subject ?? submission.name}`,
    text: textLines.join('\n'),
    html,
  });

  return { delivered: true, source: submission.source };
}
