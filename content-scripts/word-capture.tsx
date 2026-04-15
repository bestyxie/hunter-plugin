// Content script - captures word selections and shows definition tooltip
import { useState, useEffect, useRef } from 'react';
import type { PlasmoCSConfig, PlasmoGetStyle } from '@plasmohq/plasmo';

import { DictionaryAPI } from '@/lib/dictionary-api';
import { hunterStorage } from '@/lib/storage';
import type { QueuedWord, Settings } from '@/lib/storage';

interface TranslateButtonProps {
  position: { top: number; left: number };
  onClick: () => void;
}

function TranslateButton({ position, onClick }: TranslateButtonProps) {
  return (
    <button
      className="hunter-translate-button"
      style={{ position: 'absolute', top: `${position.top}px`, left: `${position.left}px` }}
      onClick={onClick}
      title="Translate"
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M5 8l6 6"></path>
        <path d="M4 14h6"></path>
        <path d="M2 5h12"></path>
        <path d="M7 2h1"></path>
        <path d="M22 22l-5-10-5 10"></path>
        <path d="M14 18h6"></path>
      </svg>
    </button>
  );
}

interface TooltipProps {
  word: string;
  sentence: string;
  sourceUrl: string;
  position: { top: number; left: number };
  onClose: () => void;
}

function CaptureTooltip({ word, sentence, sourceUrl, position, onClose }: TooltipProps) {
  const [definition, setDefinition] = useState<{
    word: string;
    pronunciation: string;
    definition: string;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [hasApiKey, setHasApiKey] = useState<boolean | null>(null);

  useEffect(() => {
    let mounted = true;

    async function fetchDefinition() {
      setLoading(true);
      setError(null);

      const settings = await hunterStorage.getSettings();
      const api = new DictionaryAPI(settings.apiKey);
      const result = await api.getSimplifiedDefinition(word);

      if (mounted) {
        if (result) {
          setDefinition(result);
        } else {
          setError('Definition unavailable');
        }
        setLoading(false);
      }
    }

    fetchDefinition();

    return () => {
      mounted = false;
    };
  }, [word]);

  // Check if user has API key
  useEffect(() => {
    let mounted = true;

    async function checkApiKey() {
      try {
        const settings: Settings = await hunterStorage.getSettings();
        if (mounted) {
          setHasApiKey(!!settings.apiKey);
        }
      } catch (error) {
        // Handle extension context invalidated (e.g., after extension reload)
        if (error instanceof Error && error.message.includes('Extension context invalidated')) {
          console.warn('Extension context invalidated, reloading page...');
          if (mounted) {
            setHasApiKey(false);
          }
          // Optionally reload the page to get fresh extension context
          // window.location.reload();
        } else if (mounted) {
          setHasApiKey(false);
        }
      }
    }

    checkApiKey();
  }, []);

  const handleSave = async () => {
    if (!definition || saving || saved || !hasApiKey) return;

    setSaving(true);

    const wordData: Omit<QueuedWord, 'timestamp'> = {
      word: definition.word,
      pronunciation: definition.pronunciation,
      definition: definition.definition,
      context: {
        sentence,
        source_url: sourceUrl,
      },
      retryCount: 0,
    };

    // Send message to background script with error handling
    chrome.runtime.sendMessage({
      action: 'addToQueue',
      word: wordData,
    }, (response) => {
      // Check for runtime.lastError
      if (chrome.runtime.lastError) {
        console.error('Failed to send message to background script:', chrome.runtime.lastError);
        setError('Failed to save word. Please try again.');
        setSaving(false);
        return;
      }

      if (response?.success) {
        setSaved(true);
        // Auto-hide after successful save
        setTimeout(() => onClose(), 1500);
      } else {
        setError('Failed to save word');
      }
      setSaving(false);
    });
  };

  const handleRetry = () => {
    setSaved(false);
    setSaving(false);
  };

  if (loading) {
    return (
      <div
        className="hunter-tooltip hunter-tooltip-loading"
        style={{ position: 'absolute', top: `${position.top}px`, left: `${position.left}px` }}
      >
        <div className="hunter-word">{word}</div>
        <div className="hunter-loading-skeleton">
          <div className="skeleton-line"></div>
          <div className="skeleton-line short"></div>
        </div>
        <button className="hunter-save-button" disabled>
          Save
        </button>
        {!hasApiKey && (
          <div className="hunter-api-key-warning">
            API key required
          </div>
        )}
        <button className="hunter-close-button" onClick={onClose}>
          ✕
        </button>
      </div>
    );
  }

  if (error) {
    return (
      <div
        className="hunter-tooltip hunter-tooltip-error"
        style={{ position: 'absolute', top: `${position.top}px`, left: `${position.left}px` }}
      >
        <div className="hunter-word">{word}</div>
        <div className="hunter-error-message">{error}</div>
        <button className="hunter-retry-button" onClick={handleRetry}>
          Try Again
        </button>
        <button className="hunter-close-button" onClick={onClose}>
          ✕
        </button>
      </div>
    );
  }

  return (
    <div
      className="hunter-tooltip"
      style={{ position: 'absolute', top: `${position.top}px`, left: `${position.left}px` }}
    >
      <button className="hunter-close-button" onClick={onClose}>
        ✕
      </button>

      <div className="hunter-word">{definition.word}</div>

      {definition.pronunciation && (
        <div className="hunter-pronunciation">{definition.pronunciation}</div>
      )}

      <div className="hunter-definition">{definition.definition}</div>

      <button
        className={`hunter-save-button ${saved ? 'saved' : ''}`}
        onClick={saved ? undefined : handleSave}
        disabled={saving || saved || !hasApiKey}
      >
        {saving ? 'Saving...' : saved ? '✓ Saved' : 'Save'}
      </button>
      {!hasApiKey && hasApiKey !== null && (
        <div className="hunter-api-key-hint">
          API key required to save
        </div>
      )}
    </div>
  );
}

// Extract sentence context around selected word
function extractSentenceContext(fullText: string, selectedText: string): string {
  // Find the position of selected text
  const selectedIndex = fullText.indexOf(selectedText);
  if (selectedIndex === -1) return fullText;

  // Find sentence boundaries (punctuation)
  const beforeSelection = fullText.substring(0, selectedIndex);
  const afterSelection = fullText.substring(selectedIndex + selectedText.length);

  // Find sentence start
  const sentenceStartRegex = /[.!?。！？]\s*([^.!?。！？]*)$/;
  let sentenceStart = 0;
  const startMatch = beforeSelection.split(sentenceStartRegex).pop();
  if (startMatch !== undefined) {
    sentenceStart = selectedIndex - startMatch.length - 2;
  }

  // Find sentence end
  const sentenceEndRegex = /\s*[.!?。！？]/;
  const endMatch = afterSelection.match(sentenceEndRegex);
  let sentenceEnd = afterSelection.length;
  if (endMatch) {
    sentenceEnd = endMatch.index ? endMatch.index + endMatch[0].length : 0;
  }

  return fullText.substring(sentenceStart, selectedIndex + selectedText.length + sentenceEnd).trim();
}

// Calculate tooltip position to avoid viewport edges
function calculateTooltipPosition(rect: DOMRect): { top: number; left: number } {
  const TOOLTIP_WIDTH = 300;
  const TOOLTIP_HEIGHT = 150;
  const MARGIN = 10;

  let top = rect.bottom + MARGIN;
  let left = rect.left;

  // Check if tooltip would go below viewport
  if (top + TOOLTIP_HEIGHT > window.innerHeight) {
    top = rect.top - TOOLTIP_HEIGHT - MARGIN;
    // If still doesn't fit, just put it at the top of viewport
    if (top < MARGIN) {
      top = MARGIN;
    }
  }

  // Check if tooltip would go right of viewport
  if (left + TOOLTIP_WIDTH > window.innerWidth) {
    left = window.innerWidth - TOOLTIP_WIDTH - MARGIN;
  }

  // Ensure minimum margin
  if (left < MARGIN) {
    left = MARGIN;
  }

  // Convert viewport coordinates to document coordinates by adding scroll offset
  return {
    top: top + window.scrollY,
    left: left + window.scrollX
  };
}

// Main content script
function WordCapture() {
  const [showTranslateButton, setShowTranslateButton] = useState(false);
  const [showTooltip, setShowTooltip] = useState(false);
  const [translateButtonData, setTranslateButtonData] = useState<{
    word: string;
    sentence: string;
    sourceUrl: string;
    position: { top: number; left: number };
  } | null>(null);
  const [tooltipData, setTooltipData] = useState<{
    word: string;
    sentence: string;
    sourceUrl: string;
    position: { top: number; left: number };
  } | null>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Listen for text selection
    const handleSelection = () => {
      const selection = window.getSelection();
      const selectedText = selection?.toString().trim();

      // Ignore empty selections or very short selections
      if (!selectedText || selectedText.length < 2) {
        if (showTranslateButton) {
          setShowTranslateButton(false);
        }
        if (showTooltip) {
          setShowTooltip(false);
        }
        return;
      }

      // Limit to 5 words (approximately 50 characters)
      if (selectedText.length > 50) {
        return; // Too long, ignore
      }

      // Check if selection is within an input field
      const activeElement = document.activeElement;
      if (activeElement && (
        activeElement.tagName === 'INPUT' ||
        activeElement.tagName === 'TEXTAREA' ||
        activeElement.getAttribute('contenteditable') === 'true'
      )) {
        return; // Don't show tooltip in input fields
      }

      const range = selection.getRangeAt(0);
      if (!range) return;

      const rect = range.getBoundingClientRect();

      // Position the translate button at bottom-right of selection
      // Add scroll offsets to convert viewport coords to document coords
      const buttonPosition = {
        top: rect.bottom + window.scrollY + 8,
        left: rect.right + window.scrollX - 32,
      };

      // Calculate tooltip position for later use
      const tooltipPosition = calculateTooltipPosition(rect);

      // Get full text content from the paragraph
      let fullText = '';
      let node = range.startContainer;
      while (node && node.nodeType !== Node.ELEMENT_NODE) {
        node = node.parentNode;
      }
      if (node && node.parentElement) {
        fullText = node.parentElement.textContent || '';
      } else {
        fullText = document.body.textContent || '';
      }

      const sentence = extractSentenceContext(fullText, selectedText);

      setTranslateButtonData({
        word: selectedText,
        sentence,
        sourceUrl: window.location.href,
        position: buttonPosition,
      });
      setShowTranslateButton(true);
      setShowTooltip(false);
    };

    // Debounce selection changes
    let selectionTimeout: NodeJS.Timeout;
    const debouncedSelection = () => {
      clearTimeout(selectionTimeout);
      selectionTimeout = setTimeout(handleSelection, 300);
    };

    document.addEventListener('mouseup', debouncedSelection);
    document.addEventListener('selectionchange', debouncedSelection);

    // Handle keyboard text selection
    document.addEventListener('keyup', (e) => {
      if (e.shiftKey) {
        debouncedSelection();
      }
    });

    return () => {
      document.removeEventListener('mouseup', debouncedSelection);
      document.removeEventListener('selectionchange', debouncedSelection);
      clearTimeout(selectionTimeout);
    };
  }, [showTranslateButton, showTooltip]);

  // Close tooltip or translate button when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (tooltipRef.current && !tooltipRef.current.contains(e.target as Node)) {
        setShowTooltip(false);
      }
      // Also close translate button if clicking outside
      const target = e.target as HTMLElement;
      if (showTranslateButton && !target.closest('.hunter-translate-button')) {
        setShowTranslateButton(false);
      }
    };

    if (showTooltip || showTranslateButton) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [showTooltip, showTranslateButton]);

  const handleTranslateButtonClick = () => {
    if (!translateButtonData) return;
    // Calculate proper tooltip position for the tooltip
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) return;

    const range = selection.getRangeAt(0);
    const rect = range.getBoundingClientRect();
    const tooltipPosition = calculateTooltipPosition(rect);

    setTooltipData({
      ...translateButtonData,
      position: tooltipPosition,
    });
    setShowTranslateButton(false);
    setShowTooltip(true);
  };

  if (!showTranslateButton && !showTooltip) {
    return null;
  }

  return (
    <div ref={tooltipRef}>
      {showTranslateButton && translateButtonData && (
        <TranslateButton
          position={translateButtonData.position}
          onClick={handleTranslateButtonClick}
        />
      )}
      {showTooltip && tooltipData && (
        <CaptureTooltip
          {...tooltipData}
          onClose={() => setShowTooltip(false)}
        />
      )}
    </div>
  );
}

export default WordCapture;

// Global handler for extension context invalidation
if (typeof window !== 'undefined') {
  window.addEventListener('unhandledrejection', (event) => {
    if (event.reason instanceof Error && event.reason.message.includes('Extension context invalidated')) {
      console.warn('Extension context invalidated - extension was reloaded');
      event.preventDefault(); // Prevent error from showing in console
    }
  });
}

export const config: PlasmoCSConfig = {
  matches: ['<all_urls>'],
  css: ['font-awesome'],
};

export const getStyle: PlasmoGetStyle = () => {
  const style = document.createElement('style');
  style.textContent = `
    .hunter-translate-button {
      position: absolute;
      z-index: 2147483647;
      width: 32px;
      height: 32px;
      background: white;
      border: 1px solid #e5e7eb;
      border-radius: 6px;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      color: #3b82f6;
      transition: all 0.15s ease;
      animation: hunter-scale-in 0.15s ease-out;
    }
    .hunter-translate-button:hover {
      background: #f3f4f6;
      border-color: #3b82f6;
      transform: scale(1.05);
    }
    .hunter-translate-button:active {
      transform: scale(0.95);
    }
    @keyframes hunter-scale-in {
      from {
        opacity: 0;
        transform: scale(0.8);
      }
      to {
        opacity: 1;
        transform: scale(1);
      }
    }
    .hunter-tooltip {
      position: absolute;
      z-index: 2147483647;
      width: 300px;
      background: white;
      border-radius: 8px;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
      padding: 16px;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      font-size: 14px;
      line-height: 1.5;
      color: #1a1a1a;
      animation: hunter-fade-in 0.15s ease-out;
    }
    @keyframes hunter-fade-in {
      from {
        opacity: 0;
        transform: translateY(-4px);
      }
      to {
        opacity: 1;
        transform: translateY(0);
      }
    }
    .hunter-close-button {
      position: absolute;
      top: 8px;
      right: 8px;
      background: none;
      border: none;
      font-size: 16px;
      color: #9ca3af;
      cursor: pointer;
      padding: 4px 8px;
      border-radius: 4px;
      transition: all 0.15s ease;
    }
    .hunter-close-button:hover {
      background: #f3f4f6;
      color: #1a1a1a;
    }
    .hunter-word {
      font-size: 18px;
      font-weight: 600;
      color: #1a1a1a;
      margin-bottom: 4px;
      padding-right: 32px;
    }
    .hunter-pronunciation {
      font-size: 13px;
      color: #6b7280;
      margin-bottom: 12px;
      font-family: 'Lucida Sans Unicode', 'Arial Unicode MS', sans-serif;
    }
    .hunter-definition {
      margin-bottom: 16px;
      color: #374151;
    }
    .hunter-save-button {
      width: 100%;
      padding: 10px 16px;
      background: #3b82f6;
      color: white;
      border: none;
      border-radius: 6px;
      font-size: 14px;
      font-weight: 500;
      cursor: pointer;
      transition: all 0.15s ease;
    }
    .hunter-save-button:hover:not(:disabled) {
      background: #2563eb;
    }
    .hunter-save-button:disabled {
      background: #9ca3af;
      cursor: not-allowed;
    }
    .hunter-save-button.saved {
      background: #10b981;
    }
    .hunter-tooltip-loading .hunter-loading-skeleton {
      display: flex;
      flex-direction: column;
      gap: 8px;
      margin-bottom: 16px;
    }
    .hunter-api-key-warning {
      margin-top: 8px;
      padding: 8px;
      background: #fef3c7;
      color: #92400e;
      border-radius: 4px;
      font-size: 12px;
      text-align: center;
    }
    .hunter-api-key-hint {
      margin-top: 8px;
      font-size: 12px;
      color: #9ca3af;
      text-align: center;
    }
    .hunter-loading-skeleton .skeleton-line {
      height: 16px;
      background: linear-gradient(90deg, #f3f4f6 25%, #e5e7eb 50%, #f3f4f6 75%);
      background-size: 200% 100%;
      border-radius: 4px;
      animation: hunter-skeleton-pulse 1.5s ease-in-out infinite;
    }
    .hunter-loading-skeleton .skeleton-line.short {
      width: 60%;
    }
    @keyframes hunter-skeleton-pulse {
      0% {
        background-position: 200% 0;
      }
      100% {
        background-position: -200% 0;
      }
    }
    .hunter-tooltip-error {
      position: absolute;
      border-left: 4px solid #ef4444;
    }
    .hunter-error-message {
      color: #ef4444;
      margin-bottom: 12px;
      font-size: 13px;
    }
    .hunter-retry-button {
      width: 100%;
      padding: 10px 16px;
      background: #ef4444;
      color: white;
      border: none;
      border-radius: 6px;
      font-size: 14px;
      font-weight: 500;
      cursor: pointer;
      transition: background 0.15s ease;
    }
    .hunter-retry-button:hover {
      background: #dc2626;
    }
    @keyframes hunter-confetti {
      0% {
        transform: translateY(0) rotate(0deg);
        opacity: 1;
      }
      100% {
        transform: translateY(-100px) rotate(720deg);
        opacity: 0;
      }
    }
    .hunter-save-button.saved::before {
      content: '✓';
      margin-right: 4px;
    }
  `;
  return style;
};
