export function requireConsent(consentGranted: boolean): void {
  if (!consentGranted) throw new Error("Consent required");
}
