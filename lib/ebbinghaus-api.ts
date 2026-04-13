// Ebbinghaus API client
// Implements POST /words and GET /words endpoints per API_SPEC.md

// Retry configuration for transient network failures
const MAX_RETRIES = 3;
const BASE_DELAY_MS = 1000; // 1 second
const MAX_DELAY_MS = 10000; // 10 seconds
const RETRYABLE_STATUS_CODES = [408, 502, 503, 504];

async function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function fetchWithRetry(
  url: string,
  options: RequestInit,
  attempt: number = 0
): Promise<Response> {
  try {
    const response = await fetch(url, options);

    // Check if status is retryable
    if (!response.ok && RETRYABLE_STATUS_CODES.includes(response.status) && attempt < MAX_RETRIES) {
      const delayMs = Math.min(BASE_DELAY_MS * Math.pow(2, attempt), MAX_DELAY_MS);
      console.log(`API: Retrying after ${delayMs}ms (attempt ${attempt + 1}/${MAX_RETRIES})`);
      await delay(delayMs);
      return fetchWithRetry(url, options, attempt + 1);
    }

    return response;
  } catch (error) {
    // Network errors are retryable
    if (attempt < MAX_RETRIES) {
      const delayMs = Math.min(BASE_DELAY_MS * Math.pow(2, attempt), MAX_DELAY_MS);
      console.log(`API: Network error, retrying after ${delayMs}ms (attempt ${attempt + 1}/${MAX_RETRIES})`);
      await delay(delayMs);
      return fetchWithRetry(url, options, attempt + 1);
    }

    throw error;
  }
}

export interface FlashcardDTO {
  front: string;
  back: string;
  note?: string;
  deckId?: string;
  source?: string;
}

export interface WordResponse {
  saved: boolean;
  id: string;
  message: string;
}

export interface WordsListResponse {
  words: Array<{
    id: string;
    word: string;
    definition: string;
    saved_at: string;
  }>;
  total: number;
  limit: number;
  offset: number;
}

export interface ApiError {
  error: string;
  message: string;
  retry_after?: number;
}

const API_BASE = 'http://localhost:3001';

import type { QueuedWord } from '@/lib/storage';

export function toFlashcardDTO(word: QueuedWord): FlashcardDTO {
  return {
    front: word.word,
    back: word.definition,
    note: word.context.sentence,
    source: word.context.source_url,
  };
}

export function isValidApiKeyFormat(key: string): boolean {
  if (!key || key.trim().length === 0) {
    return false;
  }

  const trimmedKey = key.trim();

  if (trimmedKey === 'your-api-key-here' ||
      trimmedKey === 'YOUR_API_KEY' ||
      trimmedKey.length < 16) {
    return false;
  }

  const tokenPattern = /^[A-Za-z0-9_\-\.]{16,}$/;
  return tokenPattern.test(trimmedKey);
}

export class EbbinghausAPI {
  private apiKey: string;

  constructor(apiKey: string) {
    this.apiKey = apiKey;
  }

  private get headers(): Record<string, string> {
    return {
      'Authorization': `Bearer ${this.apiKey}`,
      'Content-Type': 'application/json',
    };
  }

  async saveWord(wordData: FlashcardDTO): Promise<WordResponse> {
    const response = await fetchWithRetry(`${API_BASE}/api/extension/cards`, {
      method: 'POST',
      headers: this.headers,
      body: JSON.stringify(wordData),
    });

    if (response.ok) {
      return await response.json();
    }

    // Handle error responses
    if (response.status === 401) {
      const error: ApiError = await response.json();
      throw new Error(`Unauthorized: ${error.message}`);
    }

    if (response.status === 429) {
      const error: ApiError = await response.json();
      throw new Error(`Rate limited. Retry after ${error.retry_after} seconds.`);
    }

    if (response.status === 500) {
      throw new Error('Server error. Please try again.');
    }

    throw new Error('Failed to save word');
  }

  async saveWords(words: FlashcardDTO[]): Promise<{ saved: boolean; count: number }> {
    const response = await fetchWithRetry(`${API_BASE}/api/extension/cards`, {
      method: 'POST',
      headers: this.headers,
      body: JSON.stringify(words),
    });

    if (response.ok) {
      return await response.json();
    }

    // Handle error responses (same as single word save)
    if (response.status === 401) {
      const error: ApiError = await response.json();
      throw new Error(`Unauthorized: ${error.message}`);
    }

    if (response.status === 429) {
      const error: ApiError = await response.json();
      throw new Error(`Rate limited. Retry after ${error.retry_after} seconds.`);
    }

    if (response.status === 500) {
      throw new Error('Server error. Please try again.');
    }

    throw new Error('Failed to save words');
  }

  async listWords(limit = 50, offset = 0, source?: string): Promise<WordsListResponse> {
    const params = new URLSearchParams({
      limit: limit.toString(),
      offset: offset.toString(),
    });

    if (source) {
      params.set('source', source);
    }

    const response = await fetch(`${API_BASE}/api/extension/cards?${params}`, {
      headers: this.headers,
    });

    if (response.ok) {
      return await response.json();
    }

    throw new Error('Failed to fetch words');
  }

  async validateApiKey(): Promise<boolean> {
    try {
      await this.listWords(1, 0, 'https://example.com');
      return true;
    } catch {
      return false;
    }
  }
}
