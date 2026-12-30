import { useEffect } from 'react'

const MESSAGE = 'You have unsaved changes. Leave without saving?'

/**
 * Warn before unsaved edits are lost. `beforeunload` covers reloads and closing
 * the tab; in-app links never fire it, so their clicks are caught too.
 */
export function useUnsavedWarning(dirty: boolean): void {
  useEffect(() => {
    if (!dirty) return

    const onUnload = (event: BeforeUnloadEvent): void => {
      event.preventDefault()
    }
    const onClick = (event: MouseEvent): void => {
      const link = (event.target as Element | null)?.closest?.('a[href]')
      // New tabs, downloads and jumps within the page keep the edits.
      if (!(link instanceof HTMLAnchorElement)) return
      if (link.target === '_blank' || link.hasAttribute('download')) return
      if (link.getAttribute('href')?.startsWith('#')) return
      if (event.ctrlKey || event.metaKey || event.shiftKey) return
      if (window.confirm(MESSAGE)) return
      event.preventDefault()
      event.stopPropagation()
    }

    window.addEventListener('beforeunload', onUnload)
    window.addEventListener('click', onClick, true)
    return () => {
      window.removeEventListener('beforeunload', onUnload)
      window.removeEventListener('click', onClick, true)
    }
  }, [dirty])
}
