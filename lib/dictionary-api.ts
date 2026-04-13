// Dictionary API client
// Implements GET /entries/{word} endpoint per API_SPEC.md

export interface DictionaryResponse {
  word: string;
  phonetic: string;
  phonetics: Array<{
    text: string;
    audio?: string;
  }>;
  meanings: Array<{
    partOfSpeech: string;
    definitions: Array<{
      definition: string;
      example?: string;
      synonyms?: string[];
    }>;
  }>;
}

const API_BASE = 'https://api.dictionaryapi.dev/api/v2';

export class DictionaryAPI {
  async getDefinition(word: string): Promise<DictionaryResponse[]> {
    const response = await fetch(`${API_BASE}/entries/${encodeURIComponent(word)}`);

    if (response.status === 404) {
      // Word not found
      return [];
    }

    if (!response.ok) {
      throw new Error('Failed to fetch definition');
    }

    const data: DictionaryResponse[] = await response.json();

    if (data.length === 0) {
      return [];
    }

    return data;
  }

  // Simplified model for MVP
  async getSimplifiedDefinition(word: string): Promise<{
    word: string;
    phonetic: string;
    definition: string;
  } | null> {
    try {
      const results = await this.getDefinition(word);

      if (results.length === 0) {
        return null;
      }

      const first = results[0];
      const firstMeaning = first.meanings[0];
      const firstDefinition = firstMeaning.definitions[0];

      return {
        word: first.word,
        phonetic: first.phonetic,
        definition: firstDefinition.definition,
      };
    } catch {
      return null;
    }
  }
}
