import { afterEach, expect, it, vi } from 'vitest'

const make = vi.hoisted(() => vi.fn())
vi.mock('@/lib/server/ownerLink', () => ({ ownerManageLink: make }))
import { manageLinkOrNone } from '@/lib/server/manageLinkOrNone'

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

it('gives the link', async () => {
    make.mockResolvedValue('https://x.test/manage/t')
    expect(await manageLinkOrNone('w1', 'order')).toBe('https://x.test/manage/t')
    expect(make).toHaveBeenCalledWith('w1', { by: 'order', deadlineAtMs: expect.any(Number) })
})

it('gives nothing when it fails, and says so without details', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    make.mockRejectedValue(new Error('secret inside'))
    expect(await manageLinkOrNone('w1', 'order')).toBe('')
    expect(JSON.stringify(warn.mock.calls)).not.toContain('secret inside')
})

it('does not hold a message back for a database that does not answer', async () => {
    vi.useFakeTimers()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    make.mockReturnValue(new Promise(() => {}))
    const waiting = manageLinkOrNone('w1', 'order')
    await vi.advanceTimersByTimeAsync(5_000)
    expect(await waiting).toBe('')
})
