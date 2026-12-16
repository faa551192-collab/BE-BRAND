// hooks/useStaggerDelay — حساب تأخير التتابع حسب ترتيب العنصر.
export function useStaggerDelay(index:number, step=.045, cap=.36){ return Math.min(index*step, cap) }
