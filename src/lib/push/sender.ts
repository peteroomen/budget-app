import { sendNotification, setVapidDetails } from 'web-push'
import type { PushMessage, PushSender, PushSubscriptionRecord } from './types'

export function webPushSender(vapid: {
  publicKey: string
  privateKey: string
  subject: string
}): PushSender {
  setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey)
  return async (sub: PushSubscriptionRecord, msg: PushMessage) => {
    try {
      await sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        JSON.stringify(msg)
      )
      return { ok: true }
    } catch (e: unknown) {
      const status =
        e && typeof e === 'object' && 'statusCode' in e
          ? (e as { statusCode?: number }).statusCode
          : undefined
      return { ok: false, gone: status === 404 || status === 410, error: `push_${status ?? 'err'}` }
    }
  }
}
