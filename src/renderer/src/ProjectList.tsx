import { useRef, useState, type DragEvent, type MouseEvent, type ReactNode } from 'react'
import { Icon } from './Icons'
import { composing } from './ime'
import { useToast } from './parts'
import { Button, IconButton, Input, Menu, MenuItem, MenuSeparator, cx } from './ui'
import { t } from '../../shared/i18n'
import {
  FOLDERS_KEY,
  HIDDEN_KEY,
  REMOVED_KEY,
  foldedAll,
  hiddenProjects,
  moveToFolder,
  projectFolders,
  removedProjects,
  restoreFolder,
  savedProjects,
  shownProjects,
  sidebarGroups,
  type ProjectFolder,
  type ProjectInfo,
  type SavedProject,
} from '../../shared/projects'

// The projects in the sidebar, each with its session rows under it (renderRows) and a button to
// open a new session in it (renderAdd); a project opens and closes with a click, and with ⌥
// (Alt) held every project follows it, as does the ⋯ menu's fold-all item. The folders the
// person sorts them into open and close too, and projects taken off the list. A project moves by
// dragging it onto a folder or through its ⋯ menu (also on right-click). Keys: F2 renames a
// focused folder and Delete (or Backspace) deletes it, Delete takes a focused project off the
// list, and the menu (ui.tsx Menu) takes arrows and Esc and hands focus back.

const DRAG_TYPE = 'application/x-switchboard-project'

const CLOSED_KEY = 'claude-ide:closed-projects'

function loadClosed(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(CLOSED_KEY) ?? '[]')
    return Array.isArray(saved) ? saved.filter((n): n is string => typeof n === 'string') : []
  } catch {
    return []
  }
}

type Props = {
  projects: ProjectInfo[]
  hidden: string[]
  folders: ProjectFolder[]
  renderRows: (project: ProjectInfo) => ReactNode
  renderAdd: (project: ProjectInfo) => ReactNode
  // Decisions waiting in each project taken off the list, so they are not missed.
  hiddenPending?: Record<string, number>
  onAddProject: () => void
  onShell: (cwd: string) => void // a plain terminal in the project's folder
  // A change built on the latest saved value of the setting (writes still on their way included).
  update: (key: string, change: (current: unknown) => unknown) => void
}

export function ProjectList({ projects, hidden, folders, renderRows, renderAdd, hiddenPending = {}, onAddProject, onShell, update }: Props) {
  const toast = useToast()
  // Projects folded shut, kept per viewer.
  const [closed, setClosed] = useState<string[]>(loadClosed)
  const saveClosed = (change: (current: string[]) => string[]) =>
    setClosed(current => {
      const next = change(current)
      try {
        localStorage.setItem(CLOSED_KEY, JSON.stringify(next))
      } catch {
        // per-viewer convenience only
      }
      return next
    })
  const fold = (name: string) => saveClosed(current => (current.includes(name) ? current.filter(n => n !== name) : [...current, name]))
  // `p:<name>`, `f:<id>` or `list` (the whole list): whose ⋯ menu is open.
  const [menu, setMenu] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [showHidden, setShowHidden] = useState(false)
  const [dropOn, setDropOn] = useState<string | null>(null)
  // The row (with its ⋯ button) whose menu is open: a press inside it is not a click outside.
  const menuRow = useRef<HTMLDivElement | null>(null)
  const listMenu = useRef<HTMLSpanElement | null>(null)

  const openMenuAt = (key: string) => (event: MouseEvent) => {
    event.preventDefault()
    setMenu(key)
  }

  const groups = sidebarGroups(projects, folders)
  const changeFolders = (change: (current: ProjectFolder[]) => ProjectFolder[]) => update(FOLDERS_KEY, current => change(projectFolders(current)))
  const newFolder = (project?: string) => {
    const id = `f${Date.now().toString(36)}`
    const folder: ProjectFolder = { id, name: t('sidebar.newFolderName'), projects: [], closed: false }
    changeFolders(current => (project ? moveToFolder([...current, folder], project, id) : [...current, folder]))
    setEditing(id)
  }
  const rename = (id: string, name: string) => {
    setEditing(null)
    const clean = name.trim()
    if (clean) changeFolders(current => current.map(f => (f.id === id ? { ...f, name: clean } : f)))
  }
  const toggle = (id: string) => changeFolders(current => current.map(f => (f.id === id ? { ...f, closed: !f.closed } : f)))
  // Every project on the list shut, or every one open; the ones taken off the list keep theirs.
  // Opening all opens the closed folders too, or the projects in them would stay out of sight;
  // shutting all leaves the folders as they are. A project in a closed folder is not seen open.
  const anyOpen = shownProjects(groups).some(p => !closed.includes(p.name))
  const foldAll = (shut: boolean) => {
    saveClosed(current => foldedAll(current, projects.map(p => p.name), shut))
    if (!shut && folders.some(f => f.closed)) changeFolders(current => current.map(f => (f.closed ? { ...f, closed: false } : f)))
  }
  const move = (name: string, folderId: string | null) => changeFolders(current => moveToFolder(current, name, folderId))
  const unhide = (name: string) => update(HIDDEN_KEY, current => hiddenProjects(current).filter(h => h !== name))
  const hide = (name: string) => {
    update(HIDDEN_KEY, current => [...hiddenProjects(current).filter(h => h !== name), name])
    toast(t('sidebar.hiddenToast', { name }), 'info', { label: t('common.undo'), run: () => unhide(name) })
  }
  // A hidden project removed for good: off the saved folders and every group as well, back only
  // when a session starts in it (projects.ts stillRemoved). Undo puts it back as it was.
  const remove = (name: string) => {
    let entry: SavedProject | undefined
    let folderId: string | null = null
    update('projects', current => {
      entry = savedProjects(current).find(p => p.name === name)
      return savedProjects(current).filter(p => p.name !== name)
    })
    changeFolders(current => {
      folderId = current.find(f => f.projects.includes(name))?.id ?? null
      return current.map(f => ({ ...f, projects: f.projects.filter(p => p !== name) }))
    })
    update(HIDDEN_KEY, current => hiddenProjects(current).filter(h => h !== name))
    update(REMOVED_KEY, current => ({ ...removedProjects(current), [name]: Date.now() }))
    toast(t('sidebar.removedToast', { name }), 'info', {
      label: t('common.undo'),
      run: () => {
        update(REMOVED_KEY, current => Object.fromEntries(Object.entries(removedProjects(current)).filter(([n]) => n !== name)))
        update(HIDDEN_KEY, current => [...hiddenProjects(current).filter(h => h !== name), name])
        const back = entry
        if (back) update('projects', current => (savedProjects(current).some(p => p.name === name) ? current : [...savedProjects(current), back]))
        if (folderId) move(name, folderId)
      },
    })
  }
  const ungroup = (folder: ProjectFolder) => {
    const index = folders.findIndex(f => f.id === folder.id)
    changeFolders(current => current.filter(f => f.id !== folder.id))
    toast(t('sidebar.ungroupedToast', { name: folder.name }), 'info', {
      label: t('common.undo'),
      run: () => changeFolders(current => restoreFolder(current, folder, index)),
    })
  }

  const dragOver = (target: string) => (event: DragEvent) => {
    if (!event.dataTransfer.types.includes(DRAG_TYPE)) return
    event.preventDefault()
    event.stopPropagation()
    setDropOn(target)
  }
  const drop = (folderId: string | null) => (event: DragEvent) => {
    const name = event.dataTransfer.getData(DRAG_TYPE)
    setDropOn(null)
    if (!name) return
    event.preventDefault()
    event.stopPropagation()
    move(name, folderId)
  }

  const moreButton = (key: string, label: string) => (
    <IconButton
      icon="more"
      size="sm"
      className="row-more"
      data-more={key}
      label={label}
      aria-haspopup="menu"
      aria-expanded={menu === key}
      onClick={() => setMenu(menu === key ? null : key)}
    />
  )

  const projectRow = (p: ProjectInfo, folder: ProjectFolder | null) => (
    <div key={p.name}>
      <div className="project-line" ref={menu === `p:${p.name}` ? menuRow : undefined}>
        <button
          type="button"
          className="row project-row"
          aria-expanded={!closed.includes(p.name)}
          title={p.cwd || p.name}
          draggable
          onDragStart={event => {
            event.dataTransfer.setData(DRAG_TYPE, p.name)
            event.dataTransfer.effectAllowed = 'move'
          }}
          onDragEnd={() => setDropOn(null)}
          onClick={event => (event.altKey ? foldAll(!closed.includes(p.name)) : fold(p.name))}
          onContextMenu={openMenuAt(`p:${p.name}`)}
          onKeyDown={event => {
            if (event.key === 'Delete') {
              event.preventDefault()
              hide(p.name)
            }
          }}
        >
          <span className={`folder-chevron ${closed.includes(p.name) ? '' : 'open'}`}>
            <Icon name="expand" size="sm" />
          </span>
          <span className="project-name">{p.name}</span>
          {closed.includes(p.name) && p.pending > 0 && (
            <span className="count warn" title={t('sidebar.pendingTitle', { n: p.pending })}>
              {p.pending}
            </span>
          )}
        </button>
        {renderAdd(p)}
        {moreButton(`p:${p.name}`, t('sidebar.projectMenu'))}
        {menu === `p:${p.name}` && (
          <Menu label={t('sidebar.projectMenu')} end within={menuRow} onClose={() => setMenu(null)}>
            <MenuItem icon="terminal" onSelect={() => onShell(p.cwd)}>
              {t('row.newShell')}
            </MenuItem>
            <MenuItem icon="folder" onSelect={() => void window.ide.openFolder(p.cwd)}>
              {t('session.openFolder')}
            </MenuItem>
            <MenuSeparator />
            {folders
              .filter(f => f.id !== folder?.id)
              .map(f => (
                <MenuItem key={f.id} icon="folder" onSelect={() => move(p.name, f.id)}>
                  {t('sidebar.moveTo', { name: f.name })}
                </MenuItem>
              ))}
            <MenuItem icon="folder" onSelect={() => newFolder(p.name)}>
              {t('sidebar.moveToNew')}
            </MenuItem>
            {folder && <MenuItem onSelect={() => move(p.name, null)}>{t('sidebar.moveOut')}</MenuItem>}
            <MenuSeparator />
            <MenuItem title={t('sidebar.foldAllTitle')} onSelect={() => foldAll(anyOpen)}>
              {t(anyOpen ? 'sidebar.closeAll' : 'sidebar.openAll')}
            </MenuItem>
            <MenuItem title={t('sidebar.hideTitle')} onSelect={() => hide(p.name)}>
              {t('sidebar.hide')}
            </MenuItem>
          </Menu>
        )}
      </div>
      {!closed.includes(p.name) && <div className="project-sessions">{renderRows(p)}</div>}
    </div>
  )

  const hiddenWaiting = hidden.reduce((n, name) => n + (hiddenPending[name] ?? 0), 0)

  return (
    <section
      className={`projects ${dropOn === 'loose' ? 'drop-on' : ''}`}
      onDragOver={dragOver('loose')}
      onDragLeave={() => setDropOn(null)}
      onDrop={drop(null)}
    >
      <div className="projects-head">
        <h2>{t('sidebar.projects')}</h2>
        <span className="projects-actions" ref={menu === 'list' ? listMenu : undefined}>
          <Button variant="ghost" size="sm" onClick={onAddProject}>
            <Icon name="plus" size="sm" />
            {t('sidebar.addFolder')}
          </Button>
          {moreButton('list', t('sidebar.listMenu'))}
          {menu === 'list' && (
            <Menu label={t('sidebar.listMenu')} end within={listMenu} onClose={() => setMenu(null)}>
              <MenuItem hint={t('sidebar.newFolderTitle')} onSelect={() => newFolder()}>
                {t('sidebar.newFolder')}
              </MenuItem>
              {projects.length > 1 && (
                <MenuItem onSelect={() => foldAll(anyOpen)}>{t(anyOpen ? 'sidebar.closeAll' : 'sidebar.openAll')}</MenuItem>
              )}
            </Menu>
          )}
        </span>
      </div>
      {groups.folders.map(({ folder, items, running, pending }) => (
        <div key={folder.id} className={`project-folder ${dropOn === folder.id ? 'drop-on' : ''}`} onDragOver={dragOver(folder.id)} onDrop={drop(folder.id)}>
          <div className="project-line" ref={menu === `f:${folder.id}` ? menuRow : undefined}>
            {editing === folder.id ? (
              <Input
                compact
                className="folder-name-input"
                aria-label={t('sidebar.folderName')}
                defaultValue={folder.name}
                autoFocus
                onFocus={event => event.target.select()}
                onBlur={event => rename(folder.id, event.target.value)}
                onKeyDown={event => {
                  if (composing(event)) return
                  if (event.key === 'Enter') rename(folder.id, event.currentTarget.value)
                  if (event.key === 'Escape') setEditing(null)
                }}
              />
            ) : (
              // One click opens or closes; renaming is F2 or the ⋯ menu, so a double click never toggles twice.
              <button
                type="button"
                className="row project-row"
                aria-expanded={!folder.closed}
                title={t(folder.closed ? 'sidebar.openFolder' : 'sidebar.closeFolder')}
                onClick={() => toggle(folder.id)}
                onContextMenu={openMenuAt(`f:${folder.id}`)}
                onKeyDown={event => {
                  if (event.key === 'F2') {
                    event.preventDefault()
                    setEditing(folder.id)
                  }
                  if (event.key === 'Delete' || event.key === 'Backspace') {
                    event.preventDefault()
                    ungroup(folder)
                  }
                }}
              >
                <span className={`folder-chevron ${folder.closed ? '' : 'open'}`}>
                  <Icon name="expand" size="sm" />
                </span>
                <Icon name="folder" size="sm" />
                <span className="project-name">{folder.name}</span>
                <span className="quiet small">{items.length}</span>
                {folder.closed && running > 0 && <span className="quiet small">{t('sidebar.running', { n: running })}</span>}
                {folder.closed && pending > 0 && (
                  <span className="count warn" title={t('sidebar.pendingTitle', { n: pending })}>
                    {pending}
                  </span>
                )}
              </button>
            )}
            {moreButton(`f:${folder.id}`, t('sidebar.folderMenu'))}
            {menu === `f:${folder.id}` && (
              <Menu label={t('sidebar.folderMenu')} end within={menuRow} onClose={() => setMenu(null)}>
                <MenuItem onSelect={() => setEditing(folder.id)}>{t('sidebar.renameFolder')}</MenuItem>
                <MenuItem title={t('sidebar.removeFolderTitle')} onSelect={() => ungroup(folder)}>
                  {t('sidebar.removeFolder')}
                </MenuItem>
              </Menu>
            )}
          </div>
          {!folder.closed && (
            <div className="folder-items">
              {items.map(p => projectRow(p, folder))}
              {items.length === 0 && <p className="quiet small folder-empty">{t('sidebar.folderEmpty')}</p>}
            </div>
          )}
        </div>
      ))}
      {groups.loose.map(p => projectRow(p, null))}
      {projects.length === 0 && hidden.length === 0 && <p className="quiet projects-none">{t('sidebar.none')}</p>}
      {hidden.length > 0 && (
        <div className="hidden-projects">
          <Button variant="link" size="sm" aria-expanded={showHidden} onClick={() => setShowHidden(open => !open)}>
            {t('sidebar.hidden', { n: hidden.length })}
            {hiddenWaiting > 0 && (
              <>
                {' '}
                <span className="count warn" title={t('sidebar.pendingTitle', { n: hiddenWaiting })}>
                  {hiddenWaiting}
                </span>
              </>
            )}
          </Button>
          {showHidden &&
            hidden.map(name => (
              <div key={name} className="hidden-project">
                <span className="project-name quiet">{name}</span>
                {(hiddenPending[name] ?? 0) > 0 && (
                  <span className="count warn" title={t('sidebar.pendingTitle', { n: hiddenPending[name] ?? 0 })}>
                    {hiddenPending[name]}
                  </span>
                )}
                <Button variant="link" size="sm" onClick={() => unhide(name)}>
                  {t('sidebar.unhide')}
                </Button>
                <Button variant="link" size="sm" title={t('sidebar.removeTitle')} onClick={() => remove(name)}>
                  {t('sidebar.remove')}
                </Button>
              </div>
            ))}
        </div>
      )}
    </section>
  )
}
