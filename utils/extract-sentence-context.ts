// Extract sentence context around selected word

export function extractSentenceContext(fullText: string, selectedText: string): string {
  const selectedIndex = fullText.indexOf(selectedText)
  if (selectedIndex === -1) return fullText

  const beforeSelection = fullText.substring(0, selectedIndex)
  const afterSelection = fullText.substring(selectedIndex + selectedText.length)

  // Find sentence start
  const sentenceStartRegex = /[.!?。！？]\s*([^.!?。！？]*)$/
  let sentenceStart = 0
  const startMatch = beforeSelection.split(sentenceStartRegex).pop()
  if (startMatch !== undefined) {
    sentenceStart = selectedIndex - startMatch.length - 2
  }

  // Find sentence end
  const sentenceEndRegex = /\s*[.!?。！？]/
  const endMatch = afterSelection.match(sentenceEndRegex)
  let sentenceEnd = afterSelection.length
  if (endMatch) {
    sentenceEnd = endMatch.index ? endMatch.index + endMatch[0].length : 0
  }

  return fullText.substring(sentenceStart, selectedIndex + selectedText.length + sentenceEnd).trim()
}
