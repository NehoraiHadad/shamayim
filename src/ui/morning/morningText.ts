export const OPEN = 'סיכום בוקר'
export const TITLE = 'סיכום בוקר'
export const CLOSE = 'סגירה'
export const INTRO = 'הודעה אחת ביום לטלפון או למחשב: מזג האוויר ומה ללבוש.'
export const SAMPLE = 'כך זה ייראה'
export const TIME_LABEL = 'באיזו שעה?'
export const TURN_ON = 'להפעיל'
export const SAVE = 'לשמור את השינוי'
export const TURN_OFF = 'להפסיק את הסיכום'
export const BUSY = 'רגע…'
export const PRIVACY = 'אצלנו נשמרים רק כתובת ההתראות של המכשיר, השעה ואזור הזמן. המקום נשמר במכשיר.'
export const onText = (place: string, at: string) => `פעיל: כל בוקר ב־${at}, על ${place}.`
export const moveText = (place: string) => `הסיכום יעבור ל${place}.`
export const RESULT = {
  on: 'שלחנו עכשיו הודעה לדוגמה.',
  saved: 'השינוי נשמר.',
  off: 'הסיכום הופסק.',
  denied: 'ההתראות חסומות לאתר הזה. אפשר לאשר אותן בהגדרות הדפדפן ולנסות שוב.',
  failed: 'לא הצלחנו כרגע. אפשר לנסות שוב בעוד רגע.',
}
export const INSTALL = 'באייפון ובאייפד צריך קודם להוסיף את שמיים למסך הבית:'
export const INSTALL_STEPS = ['לוחצים על כפתור השיתוף בדפדפן.', 'בוחרים ״הוספה למסך הבית״.', 'פותחים את שמיים מהסמל החדש, וחוזרים לכאן.']
export const UNSUPPORTED = 'הדפדפן הזה לא תומך בהתראות. אפשר לנסות בכרום, בספארי או בפיירפוקס.'
