// Background service worker
// Handles queue management, sync scheduling, and extension lifecycle

import { Storage } from '@plasmohq/storage'
import { HunterStorage, type QueuedWord, type SyncState } from '@/lib/storage'
import { EbbinghausAPI, toFlashcardDTO } from '@/lib/ebbinghaus-api'

const storage = new Storage()
const hunterStorage = new HunterStorage()

interface SyncMetrics {
  lastSyncTime: number
  lastSyncStatus: 'success' | 'error' | 'rate_limited'
  consecutiveErrors: number
  retryAfter?: number
}

const SYNC_QUEUE_ALARM = 'syncQueue'
const SYNC_INTERVAL_MINUTES = 1
const MAX_RETRY_ATTEMPTS = 3

chrome.runtime.onInstalled.addListener(async (details) => {
  if (details.reason === 'install') {
    console.log('Hunter Plugin installed - initializing...')

    const settings = await hunterStorage.getSettings()
    if (!settings.apiKey) {
      console.log('First run detected - opening onboarding')
      chrome.tabs.create({ url: chrome.runtime.getURL('tabs/onboarding.html') })
    }

    await storage.set('syncMetrics', {
      lastSyncTime: Date.now(),
      lastSyncStatus: 'success',
      consecutiveErrors: 0,
    } as SyncMetrics)

    chrome.alarms.create(SYNC_QUEUE_ALARM, {
      delayInMinutes: SYNC_INTERVAL_MINUTES,
      periodInMinutes: SYNC_INTERVAL_MINUTES,
    })

    console.log('Sync alarm scheduled')
  }
})

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === SYNC_QUEUE_ALARM) {
    await syncQueue()
  }
})

async function syncQueue(): Promise<void> {
  console.log('Sync: Starting queue processing...')

  const settings = await hunterStorage.getSettings()
  if (!settings.apiKey) {
    console.log('Sync: No API key, skipping')
    return
  }

  const syncMetrics = await storage.get('syncMetrics') as SyncMetrics || {
    lastSyncTime: Date.now(),
    lastSyncStatus: 'success',
    consecutiveErrors: 0,
  }

  if (syncMetrics.retryAfter && Date.now() < syncMetrics.retryAfter) {
    const waitMinutes = Math.ceil((syncMetrics.retryAfter - Date.now()) / 60000)
    console.log(`Sync: Rate limited, retry in ${waitMinutes} minutes`)
    return
  }

  const queue = await hunterStorage.getQueue()

  if (queue.length === 0) {
    console.log('Sync: Queue empty')
    return
  }

  console.log(`Sync: Processing ${queue.length} queued words`)

  const api = new EbbinghausAPI(settings.apiKey)

  const batchSize = 10
  let processedCount = 0
  let errorCount = 0

  for (let i = 0; i < queue.length; i += batchSize) {
    const batch = queue.slice(i, i + batchSize)

    try {
      console.log(`Sync: Processing batch ${Math.floor(i / batchSize) + 1}, ${batch.length} words`)

      const flashcards = batch.map(toFlashcardDTO)
      await api.saveWords(flashcards)

      for (const word of batch) {
        await hunterStorage.removeFromQueue(word.word)
      }

      const currentSettings = await hunterStorage.getSettings()
      await hunterStorage.setSettings({
        totalSaves: (currentSettings.totalSaves || 0) + batch.length,
      })

      processedCount += batch.length

      syncMetrics.consecutiveErrors = 0
      syncMetrics.lastSyncStatus = 'success'

    } catch (error) {
      console.error('Sync: Batch processing error:', error)
      errorCount++

      if (error instanceof Error && error.message.includes('rate limited')) {
        const match = error.message.match(/retry after (\d+) seconds/)
        if (match) {
          const retrySeconds = parseInt(match[1], 10)
          syncMetrics.retryAfter = Date.now() + (retrySeconds * 1000)
          syncMetrics.lastSyncStatus = 'rate_limited'
          syncMetrics.consecutiveErrors++

          await storage.set('syncMetrics', syncMetrics)
          console.log(`Sync: Rate limited, retry after ${retrySeconds} seconds`)
          return
        }
      }

      if (error instanceof Error && error.message.includes('Unauthorized')) {
        syncMetrics.lastSyncStatus = 'error'
        syncMetrics.consecutiveErrors++
        await storage.set('syncMetrics', syncMetrics)
        console.log('Sync: Auth error - stopping sync')
        return
      }

      syncMetrics.consecutiveErrors++
      syncMetrics.lastSyncStatus = 'error'
    }
  }

  syncMetrics.lastSyncTime = Date.now()
  await storage.set('syncMetrics', syncMetrics)

  console.log(`Sync: Complete - ${processedCount} saved, ${errorCount} errors`)

  notifyStateChange()
}

async function getSyncState(): Promise<SyncState> {
  const queue = await hunterStorage.getQueue()
  const syncMetrics = await storage.get('syncMetrics') as SyncMetrics || {
    lastSyncTime: Date.now(),
    lastSyncStatus: 'success',
    consecutiveErrors: 0,
  }
  const settings = await hunterStorage.getSettings()

  const hasApiKey = !!settings.apiKey
  const isRateLimited = syncMetrics.lastSyncStatus === 'rate_limited' &&
    syncMetrics.retryAfter &&
    Date.now() < syncMetrics.retryAfter

  return {
    queueSize: queue.length,
    savedCount: settings.totalSaves || 0,
    lastSyncTime: syncMetrics.lastSyncTime,
    syncStatus: isRateLimited ? 'rate_limited' :
              syncMetrics.lastSyncStatus === 'error' ? 'error' : 'synced',
    hasApiKey,
  }
}

function notifyStateChange(): void {
  chrome.runtime.sendMessage({
    action: 'syncStateChanged',
  }).catch(() => {
    // Ignore errors - no listeners active
  })
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  switch (message.action) {
    case 'getSyncState':
      getSyncState().then(sendResponse)
      return true

    case 'syncNow':
      syncQueue().then(() => sendResponse({ success: true }))
      return true

    case 'getQueueSize':
      hunterStorage.getQueue().then(queue => sendResponse({ size: queue.length }))
      return true

    case 'addToQueue':
      handleAddToQueue(message.word).then(sendResponse)
      return true

    case 'openOptions':
      chrome.tabs.create({ url: chrome.runtime.getURL('options.html') })
      sendResponse({ success: true })
      return true

    case 'openReview':
      chrome.tabs.create({ url: 'https://ebbinghaus.example.com/review' })
      sendResponse({ success: true })
      return true

    default:
      return false
  }
})

async function handleAddToQueue(wordData: Omit<QueuedWord, 'timestamp'>): Promise<{ success: boolean; queued: boolean; error?: string }> {
  const settings = await hunterStorage.getSettings()

  if (!settings.apiKey) {
    return { success: false, queued: false, error: 'No API key configured' }
  }

  // Try direct save to API first
  try {
    const api = new EbbinghausAPI(settings.apiKey)
    const flashcard = toFlashcardDTO({
      ...wordData,
      timestamp: Date.now(),
    })
    await api.saveWord(flashcard)

    // Update save count
    await hunterStorage.setSettings({
      totalSaves: (settings.totalSaves || 0) + 1,
    })

    console.log('Queue: Direct save succeeded for', wordData.word)
    return { success: true, queued: false }
  } catch (error) {
    console.error('Queue: Direct save failed, adding to queue:', error)
  }

  // Fallback to queue for later retry
  await hunterStorage.addToQueue({
    ...wordData,
    timestamp: Date.now(),
    retryCount: 0,
  })

  return { success: true, queued: true }
}

console.log('Hunter Plugin service worker loaded')
