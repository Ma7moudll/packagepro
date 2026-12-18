export class UrlConfigError extends Error {
  varName: string;
  constructor(varName: string, reason: string);
}

export interface UrlValidationOptions {
  production?: boolean;
  required?: boolean;
}

export function isProduction(): boolean;
export function isNonPublicHost(hostname: string): boolean;
export function validatePublicOrigin(
  value: string | undefined | null,
  varName: string,
  options?: UrlValidationOptions,
): string | undefined;
export function validateBaseUrl(
  value: string | undefined | null,
  varName: string,
  options?: UrlValidationOptions,
): string | undefined;
export function validateOriginList(
  value: string | undefined | null,
  varName: string,
  options?: UrlValidationOptions,
): string[];
export function normalizeOriginHeader(
  origin: string | undefined | null,
): string | null;
export function getPublicApiOrigin(): string;
export function getPublicApiBase(): string;
export function getPublicAppOrigin(): string;
