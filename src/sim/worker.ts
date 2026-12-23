import { evaluate, type Evaluation } from './evaluate';
import type { KilnId, KilnParams } from './kilns';

export interface EvalRequest { key: string; id: KilnId; params: KilnParams }
export interface EvalResponse { key: string; result: Evaluation }

self.onmessage = (e: MessageEvent<EvalRequest>) => {
  const { key, id, params } = e.data;
  (self as unknown as Worker).postMessage({ key, result: evaluate(id, params) } satisfies EvalResponse);
};
