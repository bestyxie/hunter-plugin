// Content script - captures word selections and shows definition tooltip
import React, { useState, useEffect, useRef } from 'react'
import type { PlasmoCSConfig, PlasmoGetStyle } from 'plasmo'

import { DictionaryAPI } from '@/lib/dictionary-api'
import { hunterStorage } from '@/lib/storage'
import type { QueuedWord, Settings } from '@/lib/storage'

export const config: PlasmoCSConfig = {
  matches: ['<all_urls>'],
}

const cssText = `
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
  from { opacity: 0; transform: scale(0.8); }
  to { opacity: 1; transform: scale(1); }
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
  from { opacity: 0; transform: translateY(-4px); }
  to { opacity: 1; transform: translateY(0); }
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
.hunter-chinese-translation {
  font-size: 15px;
  color: #1a1a1a;
  margin-bottom: 12px;
  font-weight: 500;
  padding: 8px 12px;
  background: #f0f9ff;
  border-left: 3px solid #3b82f6;
  border-radius: 4px;
}
.hunter-definition {
  margin-bottom: 16px;
  color: #374151;
  font-size: 13px;
  line-height: 1.6;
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
  0% { background-position: 200% 0; }
  100% { background-position: -200% 0; }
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
.hunter-save-button.saved::before {
  content: '\\2713';
  margin-right: 4px;
}
`

export const getStyle: PlasmoGetStyle = () => {
  const style = document.createElement('style')
  style.textContent = cssText
  return style
}

interface TranslateButtonProps {
  buttonPosition: { top: number; left: number }
  onClick: () => void
}

function TranslateButton({ buttonPosition, onClick }: TranslateButtonProps) {
  const handleClick = (e: React.MouseEvent) => {
    console.log('[Hunter] TranslateButton clicked!')
    e.stopPropagation()
    onClick()
  }

  return (
    <button
      className="hunter-translate-button"
      style={{ position: 'absolute', top: `${buttonPosition.top}px`, left: `${buttonPosition.left}px` }}
      onClick={handleClick}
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
  )
}

// Global handler for extension context invalidation
if (typeof window !== 'undefined') {
  window.addEventListener('unhandledrejection', (event) => {
    if (event.reason instanceof Error && event.reason.message.includes('Extension context invalidated')) {
      console.warn('Extension context invalidated - extension was reloaded')
      event.preventDefault() // Prevent error from showing in console
    }
  })
}

interface TooltipProps {
  word: string
  sentence: string
  sourceUrl: string
  position: { top: number; left: number }
  onClose: () => void
}

function CaptureTooltip({ word, sentence, sourceUrl, position, onClose }: TooltipProps) {
  const [definition, setDefinition] = useState<{
    word: string
    pronunciation: string
    definition: string
    chineseTranslation?: string
    audio?: string
  } | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [hasApiKey, setHasApiKey] = useState<boolean | null>(null)

  useEffect(() => {
    let mounted = true

    async function fetchDefinition() {
      console.log('[Hunter] fetchDefinition called for word:', word)
      setLoading(true)
      setError(null)

      const settings = await hunterStorage.getSettings()
      const api = new DictionaryAPI(settings.apiKey)
      console.log('[Hunter] Calling DictionaryAPI.getSimplifiedDefinition...')
      const result = await api.getSimplifiedDefinition(word)
      console.log('[Hunter] DictionaryAPI result:', result)

      if (mounted) {
        if (result) {
          setDefinition(result)
        } else {
          setError('Definition unavailable')
        }
        setLoading(false)
      }
    }

    fetchDefinition()

    return () => {
      mounted = false
    }
  }, [word])

  useEffect(() => {
    let mounted = true

    async function checkApiKey() {
      try {
        const settings: Settings = await hunterStorage.getSettings()
        if (mounted) {
          setHasApiKey(!!settings.apiKey)
        }
      } catch (error) {
        // Handle extension context invalidated (e.g., after extension reload)
        if (error instanceof Error && error.message.includes('Extension context invalidated')) {
          console.warn('Extension context invalidated, reloading page...')
          if (mounted) {
            setHasApiKey(false)
          }
          // Optionally reload the page to get fresh extension context
          // window.location.reload()
        } else if (mounted) {
          setHasApiKey(false)
        }
      }
    }

    checkApiKey()
  }, [])

  const handleSave = async () => {
    if (!definition || saving || saved || !hasApiKey) return

    setSaving(true)

    const wordData: Omit<QueuedWord, 'timestamp'> = {
      word: definition.word,
      pronunciation: definition.pronunciation,
      definition: definition.definition,
      context: {
        sentence,
        source_url: sourceUrl,
      },
      retryCount: 0,
    }

    chrome.runtime.sendMessage({
      action: 'addToQueue',
      word: wordData,
    }, (response) => {
      if (chrome.runtime.lastError) {
        console.error('Failed to send message to background script:', chrome.runtime.lastError)
        setError('Failed to save word. Please try again.')
        setSaving(false)
        return
      }

      if (response?.success) {
        setSaved(true)
        setTimeout(() => onClose(), 1500)
      } else {
        setError('Failed to save word')
      }
      setSaving(false)
    })
  }

  const handleRetry = () => {
    setSaved(false)
    setSaving(false)
  }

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
    )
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
    )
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

      {definition.chineseTranslation && (
        <div className="hunter-chinese-translation">{definition.chineseTranslation}</div>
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
  )
}

function extractSentenceContext(fullText: string, selectedText: string): string {
  const selectedIndex = fullText.indexOf(selectedText)
  if (selectedIndex === -1) return fullText

  const beforeSelection = fullText.substring(0, selectedIndex)
  const afterSelection = fullText.substring(selectedIndex + selectedText.length)

  const sentenceStartRegex = /[.!?。！？]\s*([^.!?。！？]*)$/
  let sentenceStart = 0
  const startMatch = beforeSelection.split(sentenceStartRegex).pop()
  if (startMatch !== undefined) {
    sentenceStart = selectedIndex - startMatch.length - 2
  }

  const sentenceEndRegex = /\s*[.!?。！？]/
  const endMatch = afterSelection.match(sentenceEndRegex)
  let sentenceEnd = afterSelection.length
  if (endMatch) {
    sentenceEnd = endMatch.index ? endMatch.index + endMatch[0].length : 0
  }

  return fullText.substring(sentenceStart, selectedIndex + selectedText.length + sentenceEnd).trim()
}

function calculateTooltipPosition(rect: DOMRect): { top: number; left: number } {
  const TOOLTIP_WIDTH = 300
  const TOOLTIP_HEIGHT = 150
  const MARGIN = 10

  let top = rect.bottom + MARGIN
  let left = rect.left

  if (top + TOOLTIP_HEIGHT > window.innerHeight) {
    top = rect.top - TOOLTIP_HEIGHT - MARGIN
    if (top < MARGIN) {
      top = MARGIN
    }
  }

  if (left + TOOLTIP_WIDTH > window.innerWidth) {
    left = window.innerWidth - TOOLTIP_WIDTH - MARGIN
  }

  if (left < MARGIN) {
    left = MARGIN
  }

  // Convert viewport coordinates to document coordinates by adding scroll offset
  return {
    top: top + window.scrollY,
    left: left + window.scrollX
  }
}

function WordCapture() {
  const [showTranslateButton, setShowTranslateButton] = useState(false)
  const [showTooltip, setShowTooltip] = useState(false)
  const [translateButtonData, setTranslateButtonData] = useState<{
    word: string
    sentence: string
    sourceUrl: string
    buttonPosition: { top: number; left: number }
    tooltipPosition: { top: number; left: number }
  } | null>(null)
  const [tooltipData, setTooltipData] = useState<{
    word: string
    sentence: string
    sourceUrl: string
    position: { top: number; left: number }
  } | null>(null)
  const tooltipRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const handleSelection = () => {
      const selection = window.getSelection()
      const selectedText = selection?.toString().trim()

      if (!selectedText || selectedText.length < 2) {
        if (showTranslateButton) {
          setShowTranslateButton(false)
        }
        if (showTooltip) {
          setShowTooltip(false)
        }
        return
      }

      if (selectedText.length > 50) {
        return
      }

      const activeElement = document.activeElement
      if (activeElement && (
        activeElement.tagName === 'INPUT' ||
        activeElement.tagName === 'TEXTAREA' ||
        activeElement.getAttribute('contenteditable') === 'true'
      )) {
        return
      }

      const range = selection.getRangeAt(0)
      if (!range) return

      const rect = range.getBoundingClientRect()

      // Position the translate button at bottom-right of selection
      // Add scroll offsets to convert viewport coords to document coords
      const buttonPosition = {
        top: rect.bottom + window.scrollY + 8,
        left: rect.right + window.scrollX - 32,
      }

      // Calculate tooltip position for later use
      const tooltipPosition = calculateTooltipPosition(rect)

      let fullText = ''
      let node = range.startContainer
      while (node && node.nodeType !== Node.ELEMENT_NODE) {
        node = node.parentNode
      }
      if (node && node.parentElement) {
        fullText = node.parentElement.textContent || ''
      } else {
        fullText = document.body.textContent || ''
      }

      const sentence = extractSentenceContext(fullText, selectedText)

      setTranslateButtonData({
        word: selectedText,
        sentence,
        sourceUrl: window.location.href,
        buttonPosition,
        tooltipPosition,
      })
      setShowTranslateButton(true)
      setShowTooltip(false)
      console.log('[Hunter] Translate button data set:', {
        word: selectedText,
        buttonPosition,
        tooltipPosition
      })
    }

    let selectionTimeout: NodeJS.Timeout
    const debouncedSelection = () => {
      clearTimeout(selectionTimeout)
      selectionTimeout = setTimeout(handleSelection, 300)
    }

    document.addEventListener('mouseup', debouncedSelection)
    document.addEventListener('selectionchange', debouncedSelection)

    document.addEventListener('keyup', (e) => {
      if (e.shiftKey) {
        debouncedSelection()
      }
    })

    return () => {
      document.removeEventListener('mouseup', debouncedSelection)
      document.removeEventListener('selectionchange', debouncedSelection)
      clearTimeout(selectionTimeout)
    }
  }, [showTranslateButton, showTooltip])

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      // Use composedPath to properly detect clicks inside shadow DOM
      const path = e.composedPath()
      if (tooltipRef.current && !path.includes(tooltipRef.current)) {
        setShowTooltip(false)
      }
      // Close translate button if clicking outside
      if (showTranslateButton) {
        const isInsideButton = path.some(
          (el) => el instanceof HTMLElement && el.classList.contains('hunter-translate-button')
        )
        if (!isInsideButton) {
          setShowTranslateButton(false)
        }
      }
    }

    if (showTooltip || showTranslateButton) {
      document.addEventListener('click', handleClickOutside)
      return () => document.removeEventListener('click', handleClickOutside)
    }
  }, [showTooltip, showTranslateButton])

  const handleTranslateButtonClick = () => {
    console.log('[Hunter] Translate button clicked!', { translateButtonData })
    if (!translateButtonData) {
      console.error('[Hunter] No translate button data available')
      return
    }

    setTooltipData({
      word: translateButtonData.word,
      sentence: translateButtonData.sentence,
      sourceUrl: translateButtonData.sourceUrl,
      position: translateButtonData.tooltipPosition,
    })
    setShowTranslateButton(false)
    setShowTooltip(true)
    console.log('[Hunter] Tooltip should now be visible')
  }

  if (!showTranslateButton && !showTooltip) {
    return null
  }

  return (
    <div ref={tooltipRef}>
      {showTranslateButton && translateButtonData && (
        <TranslateButton
          buttonPosition={translateButtonData.buttonPosition}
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
  )
}

export default WordCapture
