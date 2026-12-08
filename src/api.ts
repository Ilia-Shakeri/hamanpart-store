export class ApiError extends Error {
  constructor(message:string,public status:number,public code?:string,public retryAfter?:number){super(message);this.name='ApiError'}
}
// Chrome before 116 and Safari before 17.4 can run this build but have no AbortSignal.any.
function firstAbort(signals:AbortSignal[]) {
  if(typeof AbortSignal.any==='function')return {signal:AbortSignal.any(signals),release:()=>{}}
  const controller=new AbortController()
  const abort=(event:Event)=>controller.abort((event.target as AbortSignal).reason)
  for(const signal of signals){if(signal.aborted)controller.abort(signal.reason);else signal.addEventListener('abort',abort)}
  return {signal:controller.signal,release:()=>{for(const signal of signals)signal.removeEventListener('abort',abort)}}
}
function requestHeaders(options:RequestInit) {
  try {
    const headers=new Headers(options.headers)
    if(options.body && !headers.has('Content-Type'))headers.set('Content-Type','application/json')
    return headers
  } catch {throw new Error('در اطلاعات واردشده نویسه نامعتبر هست. آن را اصلاح و دوباره ارسال کنید.')}
}
export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = requestHeaders(options)
  const timeout = AbortSignal.timeout(15000)
  const {signal,release} = options.signal ? firstAbort([options.signal, timeout]) : {signal:timeout,release:()=>{}}
  try {
    const response = await fetch(`/api${path}`, {
      ...options,
      credentials: 'same-origin',
      signal,
      headers,
    }).catch(() => { throw new Error('ارتباط با سرور برقرار نشد. اتصال را بررسی و دوباره تلاش کنید.') })
    const result = await response.json().catch(() => {throw new Error('پاسخ سرور خوانده نشد. دوباره تلاش کنید.')})
    if (!response.ok) {
      const wait = Number(response.headers?.get('Retry-After'))
      // A failed sign-in is also a 401, but says nothing about the current session.
      if (response.status===401 && !path.startsWith('/auth/')) window.dispatchEvent(new Event('haman:session-expired'))
      throw new ApiError(result?.error || 'انجام درخواست ممکن نشد.',response.status,result?.code,wait>0 ? wait : undefined)
    }
    return result as T
  } finally {release()}
}
export const json = (data: unknown) => JSON.stringify(data)
export const digits = (value: string) => value.replace(/[۰-۹]/g, digit => String(digit.charCodeAt(0) - 1776)).replace(/[٠-٩]/g, digit => String(digit.charCodeAt(0) - 1632))
export const normalize = (value: string) => digits(value.normalize('NFKC')).replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/[\u200c\s]+/g, ' ').trim().toLocaleLowerCase('fa')
