import { tokenizeText } from '../lib/arabicSearch';

export interface WorkerIndexBatchRequest {
  type: 'TOKENIZE_BATCH';
  jobId: string;
  languageMode: 'auto' | 'ar' | 'en';
  items: Array<{ id: string; text: string }>;
}

export interface WorkerIndexBatchResponse {
  type: 'TOKENIZE_RESULT';
  jobId: string;
  tokensById: Array<{ id: string; tokens: string[] }>;
  durationMs: number;
}

self.onmessage = (event: MessageEvent<WorkerIndexBatchRequest>) => {
  const data = event.data;
  if (data.type !== 'TOKENIZE_BATCH') return;
  const start = performance.now();
  const tokensById = data.items.map((item) => ({
    id: item.id,
    tokens: tokenizeText(item.text, data.languageMode),
  }));
  const response: WorkerIndexBatchResponse = {
    type: 'TOKENIZE_RESULT',
    jobId: data.jobId,
    tokensById,
    durationMs: Math.round((performance.now() - start) * 100) / 100,
  };
  self.postMessage(response);
};
