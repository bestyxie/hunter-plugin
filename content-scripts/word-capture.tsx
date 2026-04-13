// Content script - captures word selections and shows definition tooltip
import React, { useState, useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import type { PlasmoCSConfig, PlasmoGetStyle } from '@plasmohq/plasmo';

import { DictionaryAPI } from '@/lib/dictionary-api';
import { hunterStorage } from '@/lib/storage';
import type { QueuedWord, Settings } from '@/lib/storage';

import './word-capture.css';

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

      const api = new DictionaryAPI();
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
        style={{ top: `${position.top}px`, left: `${position.left}px` }}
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
        style={{ top: `${position.top}px`, left: `${position.left}px` }}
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
      style={{ top: `${position.top}px`, left: `${position.left}px` }}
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

  return { top, left };
}

// Main content script
function WordCapture() {
  const [showTooltip, setShowTooltip] = useState(false);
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
      const position = calculateTooltipPosition(rect);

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

      setTooltipData({
        word: selectedText,
        sentence,
        sourceUrl: window.location.href,
        position,
      });
      setShowTooltip(true);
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
  }, [showTooltip]);

  // Close tooltip when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (tooltipRef.current && !tooltipRef.current.contains(e.target as Node)) {
        setShowTooltip(false);
      }
    };

    if (showTooltip) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [showTooltip]);

  if (!showTooltip || !tooltipData) {
    return null;
  }

  return (
    <div ref={tooltipRef}>
      <CaptureTooltip
        {...tooltipData}
        onClose={() => setShowTooltip(false)}
      />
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
    /* Tooltip styles loaded from CSS file */
  `;
  return style;
};
