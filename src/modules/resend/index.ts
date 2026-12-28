export function redactResendCredentials(input: string): string {
  return input.replace(/re_[A-Za-z0-9_]+/g, "[redacted]");
}
