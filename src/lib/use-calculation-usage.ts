'use client';

import { useEffect, useRef, useState } from 'react';
import { recordBrowserToolUsage, type BrowserTool } from './browser-tool-usage';

// Count the first completed calculation after an edit. A later render can retry
// if the GA function was not ready when the result first appeared.
export function useCalculationUsage(tool: BrowserTool, ready: boolean, outcome: 'ok' | 'error' = 'ok') {
  const [edited, setEdited] = useState(false);
  const counted = useRef(false);
  useEffect(() => {
    if (edited && ready && !counted.current) {
      counted.current = recordBrowserToolUsage(tool, outcome);
    }
  });
  return () => setEdited(true);
}
