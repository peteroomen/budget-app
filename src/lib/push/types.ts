export type NotificationType = 'cap_80' | 'cap_100' | 'large_spend' | 'review_needed'

export interface PushEvent {
  type: NotificationType
  subjectKey: string
  periodKey: string
  title: string
  body: string
  url: string
  tag: string
}

export interface PushSubscriptionRecord {
  id: string
  endpoint: string
  p256dh: string
  auth: string
}

export interface PushMessage {
  title: string
  body: string
  url: string
  tag: string
}

export type PushResult = { ok: true } | { ok: false; gone: boolean; error: string }

export type PushSender = (sub: PushSubscriptionRecord, msg: PushMessage) => Promise<PushResult>
