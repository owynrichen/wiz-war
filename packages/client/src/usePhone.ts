// Phone layouts for the Library and the rules (wiz-war-830.7.5.6.6): narrow portrait or short landscape screens,
// the same breakpoints as referenceScreen.css. Portrait tablets (up to 1100 px wide) use the same list-then-detail flow:
// beside the list their preview is too narrow, and under it, out of sight (wiz-war-830.7.5.17).
import { useEffect, useState } from 'react';

export const PHONE_QUERY = '(max-width: 800px), (max-height: 500px), (orientation: portrait) and (max-width: 1100px)';

const matches = () => typeof matchMedia === 'function' && matchMedia(PHONE_QUERY).matches;

export function usePhone(): boolean {
  const [phone, setPhone] = useState(matches);
  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const mq = matchMedia(PHONE_QUERY);
    const on = () => setPhone(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return phone;
}
