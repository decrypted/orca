import type { ComputerAwakeStatus } from '../../shared/app-lifecycle/computer-awake-mode'

/** The last published Keep computer awake status and its listeners; an equal status is not sent again. */
export class ComputerAwakeStatusChannel {
  private readonly listeners = new Set<(status: ComputerAwakeStatus) => void>()
  private last: ComputerAwakeStatus | null = null

  get lastStatus(): ComputerAwakeStatus | null {
    return this.last
  }

  subscribe(listener: (status: ComputerAwakeStatus) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  publish(status: ComputerAwakeStatus): void {
    // Statuses are built with a fixed key order, so equal statuses serialize equally.
    if (JSON.stringify(this.last) === JSON.stringify(status)) {
      return
    }
    this.last = status
    for (const listener of this.listeners) {
      listener(status)
    }
  }
}
