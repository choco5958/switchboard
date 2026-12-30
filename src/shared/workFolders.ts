// Folders the app made for one session each (docs/용어.md 「따로 된 작업 폴더」): git worktrees of a
// project, so sessions that work in it at the same time do not write over each other. The setting
// `workFolders` keeps them, for the bridge (whose project a session in one is) and the window.

export type WorkFolder = {
  path: string
  repo: string // the folder it was made from, the top of its repository
  branch: string // the branch it is on
  base: string // the branch the repository was on then; '' when on none
  at: number
}

export const WORK_FOLDERS_KEY = 'workFolders'

export function workFolders(value: unknown): WorkFolder[] {
  if (!Array.isArray(value)) return []
  return value.filter((f): f is WorkFolder => !!f && typeof f === 'object' && ['path', 'repo', 'branch', 'base'].every(key => typeof (f as Record<string, unknown>)[key] === 'string') && (f as WorkFolder).path !== '')
}

const under = (root: string, cwd: string) => cwd === root || cwd.startsWith(`${root}/`) || cwd.startsWith(`${root}\\`)

export const workFolderOf = (list: readonly WorkFolder[], cwd: string): WorkFolder | undefined => list.find(f => under(f.path, cwd))

// The same place in the folder it was made from; any other folder is itself.
export function homeOf(list: readonly WorkFolder[], cwd: string): string {
  const found = workFolderOf(list, cwd)
  return found ? found.repo + cwd.slice(found.path.length) : cwd
}
