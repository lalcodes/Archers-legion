import { useCallback, useEffect, useRef, useState } from 'react';

export function useTransientFeedback<T>() {
  const [value, setValue] = useState<T | null>(null);
  const timer = useRef<number | null>(null);

  const show = useCallback((next: T | null) => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    setValue(next);
    if (next !== null) {
      timer.current = window.setTimeout(() => {
        timer.current = null;
        setValue(null);
      }, 3000);
    }
  }, []);

  useEffect(() => () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
  }, []);

  return [value, show] as const;
}
