export type NotificationType =
  | 'cap_80'
  | 'cap_100'
  | 'large_spend'
  | 'review_needed'
  | 'focus_after_spend'
  | 'focus_weekly'
  | 'focus_pace'
  | 'focus_win'

export interface PushEvent {
  type: NotificationType
  subjectKey: string
  periodKey: string
  title: string
  body: string
  url: string
  tag: string
  /**
   * Events sharing a collapse key are all recorded (so none fires later), but only the last
   * new one is pushed: a saved total that jumps past $500 and $1,000 sends one milestone.
   */
  collapseKey?: string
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
