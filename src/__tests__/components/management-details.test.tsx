// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DownloadManagementDetails } from '../../components/download-management-details'
import { MANAGEMENT_DETAILS_FILENAME } from '../../lib/management-details'

const TOKEN = 'fake-management-token'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('download management details', () => {
  it('saves the manage address and token without putting the token in a URL', async () => {
    vi.useFakeTimers()
    const blobs: Blob[] = []
    URL.createObjectURL = vi.fn((blob: Blob) => {
      blobs.push(blob)
      return 'blob:fake-id'
    })
    URL.revokeObjectURL = vi.fn()
    const links: HTMLAnchorElement[] = []
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement
    ) {
      links.push(this)
    })

    render(<DownloadManagementDetails guid="fake-guid" token={TOKEN} />)
    fireEvent.click(
      screen.getByRole('button', { name: 'Download management details' })
    )
    vi.runAllTimers()
    vi.useRealTimers()

    expect(links[0]?.download).toBe(MANAGEMENT_DETAILS_FILENAME)
    expect(links[0]?.href).toBe('blob:fake-id')
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:fake-id')

    const text = await new Promise<string>(resolve => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.readAsText(blobs[0] as Blob)
    })
    const origin = window.location.origin
    expect(text).toContain(`Manage page: ${origin}/manage/fake-guid\r\n`)
    expect(text).toContain(`Management token: ${TOKEN}\r\n`)
    expect(text).toContain('KEEP THIS FILE PRIVATE')
    for (const url of text.match(/https?:\/\/\S+/g) ?? []) {
      expect(url).not.toContain(TOKEN)
    }
  })
})
