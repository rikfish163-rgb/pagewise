'use client';

import { useEffect } from 'react';
import { installChunkReloadHandlers } from '../lib/chunk-reload';

export default function ChunkReloadGuard() {
  useEffect(() => installChunkReloadHandlers(), []);
  return null;
}
