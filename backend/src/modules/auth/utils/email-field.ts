import { z } from 'zod';

/** Emails are matched case-insensitively by normalizing at the edge: the User.email unique index is case-sensitive. */
export const emailField = z.string().trim().toLowerCase().email('Invalid email format');
