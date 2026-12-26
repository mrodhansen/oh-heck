import { useEffect, useRef } from 'react';

export function useActivePlayer<T extends HTMLElement>(id: string | null | undefined) {
  const active = useRef<T>(null);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!list.current || !active.current) return;
    const keepVisible = () => active.current?.scrollIntoView({ block: 'nearest' });
    keepVisible();
    const observer = new ResizeObserver(keepVisible);
    observer.observe(list.current);
    return () => observer.disconnect();
  }, [id]);
  return { active, list };
}
