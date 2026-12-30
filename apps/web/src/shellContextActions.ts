export interface ShellContextActions {
  routeName: string
  onPage: boolean
  reader: boolean
  readerScale: number
  panelKind: 'vault' | 'host'
  canBack: boolean
  canForward: boolean
  back: () => void
  forward: () => void
  onSearch: () => void
  onNewPage: () => void
  onNewFolder: () => void
  onNewBoard: () => void
  onNewDatabase: () => void
  onHome: () => void
  onSettings: () => void
  onExpandAll: () => void
  onCollapseAll: () => void
  onToggleReader: () => void
  onTogglePagePanel: () => void
  onHistory?: () => void
  onFindInPage: () => void
  onNotify?: (msg: string) => void
}

let getter: (() => ShellContextActions) | null = null

export function registerShellContextActions(getActions: () => ShellContextActions): () => void {
  getter = getActions
  return () => {
    if (getter === getActions) getter = null
  }
}

export function getShellContextActions(): ShellContextActions | null {
  return getter ? getter() : null
}
