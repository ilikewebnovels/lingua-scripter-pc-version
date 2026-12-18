import { Capacitor, registerPlugin } from '@capacitor/core';
import type { BatchResult } from './library';
export const native = Capacitor.getPlatform() === 'android';
export const reader = registerPlugin<{
  vault(options: { provider: string; key?: string }): Promise<{ key: string }>;
  start(options: { provider: string; model: string; rows: object[] }): Promise<void>;
  status(options: { stop?: boolean; ack?: string }): Promise<{ message: string; running: boolean; result?: BatchResult }>;
  exchange(options: { pair: string; data: object }): Promise<{ id: string; revision: string; book?: string }>;
}>('Reader');
