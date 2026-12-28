export interface ResendAdapter {
  send(email: { to: string; subject: string; html: string; idempotencyKey?: string }): Promise<{ id: string }>;
}

export function resendFactory(available: boolean, domain: string): ResendAdapter | null {
  if (!available) return null;
  return {
    async send(email) {
      return { id: `resend-${email.to}` };
    },
  };
}
