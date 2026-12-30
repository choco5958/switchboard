import { useEffect, useState } from 'react'
import type { WorkCheck } from '../../shared/types'
import type { WorkFolder } from '../../shared/workFolders'
import { projectName } from '../../shared/projects'
import { labelled, listed, t } from '../../shared/i18n'
import { ago } from './model'
import { useToast, type ShowToast } from './parts'
import { homeShort } from './StartBox'
import { Button, Confirm, SettingRow } from './ui'

// A session's own work folder (src/shared/workFolders.ts) on the screen: what is lost with it when
// it is removed, asked where the session closes and in the settings, and the list of those there are.

const FILES = 5
const some = (files: readonly string[]) => listed([...files.slice(0, FILES), files.length > FILES && '…'])

// What the folder holds; null until that is known.
export function useWorkCheck(path: string | undefined): WorkCheck | null {
  const [check, setCheck] = useState<WorkCheck | null>(null)
  useEffect(() => {
    setCheck(null)
    if (!path) return
    let gone = false
    void window.ide.workCheck(path).then(found => !gone && setCheck(found))
    return () => {
      gone = true
    }
  }, [path])
  return check
}

export function WorkLoss({ check, folder }: { check: WorkCheck | null; folder: WorkFolder }) {
  if (!check) return <p className="quiet">{t('work.looking')}</p>
  if (!check.exists) return <p className="quiet">{t('work.gone')}</p>
  const lost = [
    check.changed.length > 0 ? labelled(t('taskView.uncommitted', { n: check.changed.length }), some(check.changed)) : '',
    check.kept.length > 0 ? labelled(t('taskView.kept', { n: check.kept.length }), some(check.kept)) : '',
    check.loose > 0 ? t('taskView.loose', { n: check.loose }) : '',
    check.unread ? t('taskView.unread') : '',
  ].filter(Boolean)
  return (
    <div className="work-loss">
      {lost.length > 0 && (
        <>
          <p className="strong">{t('work.loses')}</p>
          <ul>
            {lost.map(line => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </>
      )}
      {check.ahead !== 0 ? (
        <p>{t(check.ahead > 0 ? 'work.ahead' : 'work.aheadUnknown', { n: check.ahead, branch: folder.branch })}</p>
      ) : (
        lost.length === 0 && <p className="quiet">{t('work.allThere')}</p>
      )}
    </div>
  )
}

export async function removeWorkFolder(path: string, force: boolean, toast: ShowToast): Promise<void> {
  const reply = await window.ide.workRemove(path, force)
  if (reply.ok) toast(t('work.removed'))
  else toast(reply.error ?? '', 'bad')
}

// Every such folder there is: a closed session leaves its own behind when the person keeps it.
export function WorkFoldersSection({ folders }: { folders: readonly WorkFolder[] }) {
  const toast = useToast()
  const [asked, setAsked] = useState<WorkFolder | null>(null)
  const check = useWorkCheck(asked?.path)
  if (folders.length === 0) return <p className="setting-row quiet">{t('work.none')}</p>
  return (
    <>
      {[...folders]
        .sort((a, b) => b.at - a.at)
        .map(one => (
          <SettingRow key={one.path} title={labelled(projectName(one.repo), one.branch)} hint={listed([t('work.madeAt', { ago: ago(one.at) }), homeShort(one.path)])}>
            <Button size="sm" onClick={() => void window.ide.openFolder(one.path)}>
              {t('session.openFolder')}
            </Button>
            <Button size="sm" onClick={() => setAsked(one)}>
              {t('work.remove')}
            </Button>
          </SettingRow>
        ))}
      {asked && (
        <Confirm title={t('work.removeAsk')} action={t('work.remove')} disabled={!check} onConfirm={() => void removeWorkFolder(asked.path, true, toast)} onClose={() => setAsked(null)}>
          <p>
            <b>{labelled(projectName(asked.repo), asked.branch)}</b>
          </p>
          <WorkLoss check={check} folder={asked} />
          {check?.users && check.users.length > 0 && <p>{labelled(t('taskView.users', { n: check.users.length }), some(check.users))}</p>}
        </Confirm>
      )}
    </>
  )
}
