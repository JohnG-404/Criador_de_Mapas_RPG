/** Ícones das ferramentas e das camadas. */
import type { ToolId } from '../editor/Editor';

export const TOOL_ICONS: Record<ToolId, string> = {
  pan: 'M12 2v20M2 12h20M12 2l-3 3M12 2l3 3M12 22l-3-3M12 22l3-3M2 12l3-3M2 12l3 3M22 12l-3-3M22 12l-3 3',
  select: 'M5 3l13 8-6 1.5L9 19z',
  brush: 'M4 20c3 0 5-1.5 5-4 0-1.6-1.4-3-3-3-2.2 0-3 2-3 4 0 1.2-.5 2.3-1 3h2zM9.5 13.5 20 3l1 1-10.5 10.5',
  eraser: 'M4 16l9-9 6 6-7 7H7zM9 20h11',
  elevation: 'M2 20l6-10 4 6 3-4 7 8zM8 10l2.2 3.6M15 12l1.6 2',
  path: 'M8 21c-3-5 7-6 4-10-2-3-4-4-2-8M16 21c-1-4 5-6 3-10-1.5-3-3-4-2-8M13 19v-1.5M15.5 13.5v-1.5M14 7V5.5',
  bucket: 'M5 11l7-7 7 7-7 7zM5 11h14M20 15c0 1.5 1 2.5 1 3.5a1 1 0 1 1-2 0c0-1 1-2 1-3.5z',
  wall: 'M3 6h18v12H3zM3 12h18M9 6v6M15 12v6',
  door: 'M5 21V4h10v17M15 4l4 2v15M3 21h18M12 12.5v.5',
  object: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5',
  fog: 'M4 10h11a3 3 0 1 0-3-3M3 14h15a3 3 0 1 1-3 3M6 18h5',
  light: 'M12 3v2M4.6 6.6l1.4 1.4M19.4 6.6 18 8M2.5 13h2M19.5 13h2M9.5 18h5M10.5 21h3M12 8a4.5 4.5 0 0 0-2.5 8.2V18h5v-1.8A4.5 4.5 0 0 0 12 8z',
  effects: 'M10 3l1.6 4.9L16.5 9.5l-4.9 1.6L10 16l-1.6-4.9L3.5 9.5l4.9-1.6zM18 13l.9 2.6 2.6.9-2.6.9L18 20l-.9-2.6-2.6-.9 2.6-.9zM18.5 3v4M16.5 5h4',
  ruler: 'M3 17 17 3l4 4L7 21zM7 13l2 2M10 10l2 2M13 7l2 2',
  note: 'M5 3h10l4 4v14H5zM15 3v4h4M8 11h8M8 15h6',
  label: 'M5 7V4h14v3M12 4v16M9 20h6',
  link: 'M3 20h5v-5h5v-5h5V5h3M14 4l4 1-1 4',
  token: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM7.5 17.5c1-2 2.6-3 4.5-3s3.5 1 4.5 3',
};

export const EYE = 'M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12zM12 9.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5z';
export const EYE_OFF = 'M3 3l18 18M10.6 6.1A10 10 0 0 1 12 6c6.5 0 10 6 10 6a17 17 0 0 1-3 3.5M6.6 6.6C3.7 8.4 2 12 2 12s3.5 6 10 6c1.7 0 3.2-.4 4.4-1';
export const LOCK = 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3';
export const UNLOCK = 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 6.8-1.2';

export function ToolIcon({ d, size = 20 }: { d: string; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

