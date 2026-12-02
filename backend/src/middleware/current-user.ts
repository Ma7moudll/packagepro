import { prisma } from '../lib/prisma';
import { AuthenticationError } from '../utils/errors';

/**
 * The user as the database sees them now. The access token proves who signed in
 * and when; it does not carry authority. Role and existence come from here on
 * every request, so a demoted or deleted user loses access at once.
 */
export async function resolveCurrentUser<T extends { userId: string; role: string }>(payload: T): Promise<T> {
  const row = await prisma.user.findUnique({ where: { id: payload.userId }, select: { role: true, email: true } });
  if (!row) throw new AuthenticationError('Invalid token');
  return { ...payload, role: row.role, email: row.email } as T;
}
