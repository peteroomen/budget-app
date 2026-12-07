export interface EmailMessage {
  to: string
  subject: string
  html: string
  text: string
  headers?: Record<string, string>
}

export type EmailSender = (msg: EmailMessage) => Promise<{ ok: boolean; error?: string }>

/** Resend over its HTTP API. No SDK dependency. */
export function resendSender(apiKey: string, from: string): EmailSender {
  return async (msg) => {
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from,
          to: msg.to,
          subject: msg.subject,
          html: msg.html,
          text: msg.text,
          ...(msg.headers ? { headers: msg.headers } : {}),
        }),
      })
      if (!res.ok) return { ok: false, error: `resend_${res.status}` }
      return { ok: true }
    } catch {
      return { ok: false, error: 'resend_unavailable' }
    }
  }
}
