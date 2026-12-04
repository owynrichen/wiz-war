// Phone layouts for the Library and the rules (wiz-war-830.7.5.6.6): narrow portrait or short landscape screens,
// the same breakpoints as referenceScreen.css.
import { useEffect, useState } from 'react';

export const PHONE_QUERY = '(max-width: 800px), (max-height: 500px)';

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
