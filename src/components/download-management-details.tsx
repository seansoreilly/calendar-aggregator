import { Download } from 'lucide-react'
import { downloadManagementDetails } from '../lib/management-details'
import { trackEvent } from '../lib/gtag'

interface DownloadManagementDetailsProps {
  guid: string
  token: string
}

export function DownloadManagementDetails({
  guid,
  token,
}: DownloadManagementDetailsProps): React.JSX.Element {
  const handleClick = (): void => {
    downloadManagementDetails({ origin: window.location.origin, guid, token })
    trackEvent('management_details_downloaded')
  }

  return (
    <div className="mt-3">
      <button
        type="button"
        onClick={handleClick}
        className="inline-flex min-h-11 items-center gap-2 border border-ink px-5 py-2 text-sm font-semibold text-ink transition-colors hover:bg-ink hover:text-paper"
      >
        <Download className="h-4 w-4" aria-hidden="true" />
        Download management details
      </button>
      <p className="mt-1.5 text-xs text-graphite">
        Saves a text file with your manage page address and token. Keep it
        private: anyone with the token can edit or delete the collection.
      </p>
    </div>
  )
}
