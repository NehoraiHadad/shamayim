import type { FeedbackKind } from '../../data/feedback'
import type { SendResult } from '../../data/feedbackSend'

export const OPEN = 'הצעה או תקלה?'
export const TITLE = 'ספרו לנו'
export const CLOSE = 'סגירה'
export const KIND_LABEL = 'על מה?'
export const KINDS: Record<FeedbackKind, { name: string; prompt: string }> = {
  bug: { name: 'משהו לא עובד', prompt: 'מה קרה? מה ציפיתם שיקרה?' },
  idea: { name: 'יש לי רעיון', prompt: 'מה היה עוזר לכם באפליקציה?' },
  other: { name: 'אחר', prompt: 'כתבו כאן…' },
}
export const TEXT_LABEL = 'הפרטים'
export const CONTACT_LABEL = 'שם או מייל לחזרה'
export const CONTACT_HINT = 'לא חובה. בלי זה הפנייה אנונימית.'
export const ATTACH = 'לצרף פרטים טכניים שיעזרו להבין'
export const ATTACH_HINT = 'השעה, המקום שמוצג (מעוגל לקילומטר), סוג המכשיר והמסך. בלי כתובת IP ובלי המיקום שלכם.'
export const WHAT_IS_SENT = 'מה בדיוק נשלח?'
export const SEND = 'שליחה'
export const SENDING = 'שולח…'
export const RESULT: Record<SendResult, string> = {
  sent: 'תודה! קיבלנו, וזה עוזר לשפר.',
  busy: 'נשלחו הרבה פניות ממש עכשיו. אפשר לנסות שוב בעוד דקה.',
  failed: 'לא הצלחנו לשלוח. הטקסט נשמר כאן, אפשר לנסות שוב.',
}
export const AGAIN = 'לשלוח עוד משהו'
export const ANIMATION_PAUSE = 'עצירת האנימציה'
export const ANIMATION_PLAY = 'הפעלת האנימציה'
