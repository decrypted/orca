import { toast } from 'sonner'
import {
  formatWorkspaceCreateError,
  getWorkspaceCreateErrorNotice
} from './workspace-create-error-format'

/** Error toast for a failed create; the help, when there is one, goes into the description. */
export function toastWorkspaceCreateError(
  error: unknown,
  options?: Parameters<typeof toast.error>[1]
): void {
  const notice = getWorkspaceCreateErrorNotice(formatWorkspaceCreateError(error))
  toast.error(notice.title, { ...options, description: notice.description })
}
