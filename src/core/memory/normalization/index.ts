export function stripHtml(html: string): string {
  if (typeof document === 'undefined') return ''
  const withBreaks = html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|blockquote)>/gi, '\n')
    .replace(/<hr\s*\/?>/gi, '\n\n')
  const div = document.createElement('div')
  div.innerHTML = withBreaks
  return (div.textContent ?? '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export function normalize(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '')
}

export function normalizeSentence(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .trim()
}

const STOP_WORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for',
  'of', 'with', 'by', 'from', 'as', 'is', 'was', 'are', 'were', 'be',
  'been', 'being', 'have', 'has', 'had', 'do', 'does', 'did', 'will',
  'would', 'could', 'should', 'may', 'might', 'shall', 'can', 'need',
  'this', 'that', 'these', 'those', 'it', 'its', 'they', 'them', 'their',
  'we', 'us', 'our', 'you', 'your', 'he', 'she', 'him', 'her', 'his',
  'not', 'no', 'nor', 'so', 'if', 'then', 'than', 'just', 'about',
  'up', 'out', 'down', 'off', 'over', 'under', 'again', 'further',
  'once', 'here', 'there', 'when', 'where', 'why', 'how', 'all', 'each',
  'every', 'both', 'few', 'more', 'most', 'other', 'some', 'such',
  'only', 'own', 'same', 'too', 'very', 'into', 'through', 'during',
  'before', 'after', 'above', 'below', 'between', 'am', 'im', 'ill',
  'ive', 'id', 'lets',
  'hello', 'hey', 'hi', 'bye', 'goodbye', 'thanks', 'thank', 'okay', 'ok',
  'yes', 'yeah', 'yep', 'nope', 'sure', 'test', 'testing', 'today', 'tomorrow',
  'yesterday', 'morning', 'afternoon', 'evening', 'night', 'went', 'came',
  'made', 'got', 'took', 'said', 'told', 'asked', 'called', 'tried', 'like',
  'really', 'actually', 'almost', 'around', 'already', 'always', 'still',
  'well', 'good', 'great', 'nice', 'bad', 'fine', 'thing', 'things', 'time',
])

export function isStopWord(word: string): boolean {
  return STOP_WORDS.has(word.toLowerCase())
}

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s'-]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
}

export function getSentences(text: string): string[] {
  return text
    .split(/[.!?\n]+/)
    .map((s) => s.trim())
    .filter(Boolean)
}
